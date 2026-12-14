"""Public, memory-only chat queue. Only nginx can reach the Unix listener."""
import base64
from collections import OrderedDict, deque
from contextlib import ExitStack
import hashlib
from http.server import BaseHTTPRequestHandler
import json
import os
from pathlib import Path
import re
import secrets
import socketserver
import threading
import time
import layer
import knowledge

ORIGIN = "https://qwen.arq.fyi"
HEALTH = Path("/run/arq-qwen-guard/health.json")
CAPACITY = 6
TTL = 300
SYSTEM = ("You are Qwen, an AI model hosted on the ARQ execution layer. Answer directly in one or two sentences, "
          "within 70 words. If unsure, say so. You cannot read live data, accounts or wallets.")


def instructions(turns, block=None):
    topics = knowledge.topics_for(turns)
    if re.search(r"\b(gemma|phi[ -]?4|huihui|dolphin)\b",turns[-1],re.I) and re.search(r"\b(arq|execution|receipt|chain|weights|hosted)\b",turns[-1],re.I):
        return ("You are Qwen hosted on ARQ. Gemma 3 4B and Phi-4 Mini run on the ARQ execution layer. "
                "ARQ archives their weight bytes in mainnet blocks. Check explorer.arq.fyi/models/ for current progress. "
                "Regular chat publishes anonymous activity receipts. Prompt and reply text stay out of receipts. "
                "A receipt confirms inclusion only. Private chats have no public receipts.")
    if re.search(r"regular chat|execution layer|activity receipts?|prompt receipts?",turns[-1],re.I):
        return ("Quote this exact ARQ deployment note in your answer. Four AI workers on the ARQ execution layer "
                "generate regular answers. Mainnet validators record anonymous prompt and reply receipts. "
                "The message text stays out of the ledger.")
    if topics and topics[0] == "deployment":
        return ("Explain this deployment in first person. This is regular Qwen chat hosted on ARQ. "
                "This chat runs on the ARQ execution layer. ARQ mainnet records anonymous activity receipts for prompts and completed replies. The text stays on the execution layer. "
                "For validator-executed inference, open https://qwen.arq.fyi/public.html. "
                "Only the separate public mode permanently publishes questions and answers.")
    if topics == ["identity"]:
        return "Introduce yourself with exactly this sentence and nothing else: " + knowledge.IDENTITY
    notes, _ = knowledge.reference(turns, block)
    if not notes:
        return SYSTEM
    return (SYSTEM + " Use these verified project notes to answer. If the requested detail "
            "is missing, say you don't know. Do not invent addresses, financial data, or names. "
            + " ".join(notes))


def snapshot():
    try:
        report = json.loads(HEALTH.read_bytes())
        if 0 <= time.monotonic() - report["checked"] < 7 and time.time() - report["published"] < 7:
            return report.get("block")
    except (OSError, KeyError, ValueError, TypeError):
        pass
    return None


def healthy():
    block = snapshot()
    return block["height"] if block else None


def prepare(turns):
    if type(turns) is not list or len(turns) not in (1, 3, 5, 7, 9):
        raise ValueError()
    for i, text in enumerate(turns):
        if (not isinstance(text, str) or not text.strip() or len(text.encode()) > (2048 if i % 2 else 512)
                or any(part in text for part in ("<|", "<think>", "</think>", "\x00"))):
            raise ValueError()
    return turns


def format_chat(turns, block=None, *, private=False):
    def message(role, value):
        return f"<|im_start|>{role}\n{value}<|im_end|>\n"
    topics = knowledge.topics_for(turns)
    # Preserve the same general question template as the public tokenizer.
    # Project instructions belong only on questions about the project.
    system = instructions(turns, block) if topics or re.search(
        r"regular chat|execution layer|(?:gemma|phi|huihui|dolphin).*arq|activity receipts?", turns[-1],re.I) else ""
    if private and (set(topics) & {"deployment","privacy","ai","proof","model","sponsor","steps"} or "regular" in system.lower()):
        system = ("You are Qwen hosted on ARQ. This is private chat. This chat runs on the ARQ execution layer. "
                  "The browser encrypts messages and the model host reads them to answer. "
                  "There is no saved chat, receipt or on-chain proof for this question.")
    return ((message("system", system) if system else "")
            + "".join(message("assistant" if i % 2 else "user", v) for i, v in enumerate(turns))
            + "<|im_start|>assistant\n<think>\n\n</think>\n\n")


def encode(value):
    return base64.b64encode(value).decode("ascii")


class Chat:
    def __init__(self, committee):
        self.committee = committee
        self.compute = threading.Lock()
        self.cv = threading.Condition()
        self.jobs = OrderedDict()
        self.pending = deque()
        self.salt = secrets.token_bytes(32)

    def expire(self):
        now = time.monotonic()
        while self.jobs:
            first = next(iter(self.jobs.values()))
            if not first.get("done") or (now - first["done"] < TTL and len(self.jobs) <= 32):
                break
            self.jobs.popitem(last=False)

    def handle(self, path, body, ip):
        key = body.get("id")
        if not isinstance(key, str) or not re.fullmatch("[a-f0-9]{64}", key):
            return 400, {}
        with self.cv:
            self.expire()
            job = self.jobs.get(key)
            if path == "/api/ask":
                turns = prepare(body["turns"])
                if job is not None:
                    if job["turns"] != turns:
                        return 409, {}
                else:
                    client = hashlib.sha256(self.salt + ip.encode()).digest()
                    if len(self.pending) >= CAPACITY or any(j["client"] == client for j in self.pending):
                        return 429, {}
                    if not healthy():
                        return 503, {}
                    job = dict(client=client, turns=turns, seats=[], state="queued", trace={})
                    self.jobs[key] = job
                    self.pending.append(job)
                    self.cv.notify_all()
            if not job:
                return 404, {}
            if job.get("done"):
                return 200, job["reply"]
            return 202, dict(state=job["state"], ahead=self.pending.index(job), seats=job["seats"][:], **job["trace"])

    def private_answer(self, text):
        # One execution layer worker. Never create jobs, signatures or receipt hashes.
        if self.pending or not healthy():
            raise RuntimeError
        prepare([text])
        prompt = format_chat([text], private=True)
        if len(layer.post(0, "/tokenize", dict(content=prompt, add_special=True,
                                              parse_special=True))["tokens"]) > 880:
            raise ValueError
        return layer.terminology(layer.post(0, "/completion", dict(layer.PARAMS, prompt=prompt))["content"])

    def activity(self, text=None):
        if os.environ.get("ARQ_QWEN_ATTACH") == "1":
            try:
                import ai_activity
                return ai_activity.store(ai_activity.make("qwen",text)[0])
            except (OSError,ValueError,ImportError):
                print("Activity receipt unavailable",flush=True)

    def answer(self, job):
        c = self.committee
        turns = job["turns"]
        if knowledge.topics_for(turns) in (["identity"], ["deployment"], ["deployment", "ai"]):
            turns = turns[-1:]
        started = time.monotonic()
        block = snapshot()
        if block is None:
            return {"state": "paused"}
        anchor = {k: block[k] for k in ("height", "root", "archive")}

        # Count the actual chat template. Trim complete prior exchanges only.
        while True:
            prompt = format_chat(turns, block)
            count = len(layer.post(0, "/tokenize", dict(content=prompt, add_special=True,
                                                       parse_special=True))["tokens"])
            if count <= 880:
                break
            if len(turns) == 1:
                return {"state": "length"}
            turns = turns[2:]
        req = dict(session=c.session, index=c.index, parent=c.parent, prompt=prompt,
                   model_sha256=layer.MODEL, runtime_sha256=layer.RUNTIME, parameters=layer.PARAMS)
        _, sources = knowledge.reference(turns, block)
        req.update(anchor=anchor, sources=sources, nonce=secrets.token_hex(32), terminology="ARQ_EXECUTION_V1")
        trace = dict(anchor=anchor, inputTokens=count,
                     requestHash=layer.digest(b"ARQ_QWEN_REQUEST_V1", req).hex())
        with self.cv:
            job["trace"] = trace

        start_event=self.activity()
        def signed(seat):
            with self.cv:
                job["seats"].append(seat)
                job["state"] = "signing"
        result, cert, root = c.certify(req, signed)
        if not healthy():
            return {"state": "paused"}
        c.parent = root
        c.index += 1
        queued = False
        if os.environ.get("ARQ_QWEN_ATTACH") == "1":
            try:
                import qwen_live
                qwen_live.enqueue(root)
                queued = True
            except (OSError, ValueError, ImportError):
                print("Receipt publication unavailable",flush=True)
        keys = [encode((c.public / f"{i}.pub").read_bytes()) for i in layer.SEATS]
        return dict(state="complete", result=result, root=root, request=req, queued=queued,
                    prompt_event=start_event, reply_event=self.activity(result.get("text")),
                    history=(len(turns)-1)//2, certificate=encode(cert), keys=keys,
                    elapsed=round(time.monotonic() - started, 2), **trace)

    def run(self):
        while True:
            with self.cv:
                self.expire()
                if not self.pending:
                    # Reclaim one-use signing reservations while the queue is idle.
                    if self.committee.index >= 1200:
                        os._exit(0)
                    self.cv.wait(timeout=10)
                    continue
                job = self.pending[0]
                job["state"] = "running"
            try:
                with self.compute:
                    reply = self.answer(job) if healthy() else {"state": "paused"}
            except Exception:
                # Never emit questions, server responses or stack traces to the journal.
                reply = {"state": "failed"}
                if any(server.poll() is not None for server in self.committee.servers):
                    os._exit(1)
            with self.cv:
                job.update(done=time.monotonic(), reply=reply)
                self.pending.popleft()
                del job, reply


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, status, obj):
        payload = layer.canonical(obj)
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path != "/api/status":
            return self.respond(404, {})
        block = snapshot()
        height = block["height"] if block else None
        chat = self.server.chat
        if any(server.poll() is not None for server in chat.committee.servers):
            os._exit(1)
        self.respond(200, dict(block=block, height=height, ready=bool(height), capacity=CAPACITY,
                               occupied=len(chat.pending), model="Qwen3 1.7B · ARQ", model_sha256=layer.MODEL))

    def do_POST(self):
        if (self.path not in ("/api/sealed-key", "/api/sealed", "/api/ask", "/api/poll", "/api/public", "/api/public-status") or self.headers.get("Origin") != ORIGIN
                or self.headers.get("Content-Type", "") != "application/json"):
            return self.respond(403, {})
        try:
            self.connection.settimeout(5)
            n = int(self.headers["Content-Length"])
            if not 1 <= n <= 16384:
                raise ValueError()
            body = json.loads(self.rfile.read(n))
            if type(body) is not dict:
                raise ValueError()
            if self.path in ("/api/sealed-key", "/api/sealed"):
                import sealed_chat
                chat = self.server.chat
                reply = sealed_chat.handle(self.path, body, "qwen", chat.compute, chat.private_answer)
            elif self.path in ("/api/public", "/api/public-status"):
                import public_chat
                block = snapshot() if self.path=="/api/public" else None
                if self.path=="/api/public" and not block:
                    return self.respond(503, {"state":"paused"})
                client=hashlib.sha256(self.server.chat.salt+(self.headers.get("X-Real-IP") or "").encode()).hexdigest()
                reply = public_chat.handle(self.path,body,block,client=client)
            else:
                reply = self.server.chat.handle(self.path, body, self.headers["X-Real-IP"] or "")
        except (ValueError, TypeError, KeyError, RecursionError):
            reply = 400, {}
        self.respond(*reply)


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    request_queue_size = 32
    def handle_error(self, *args):
        pass


def main():
    root = Path(os.environ["RUNTIME_DIRECTORY"])
    private = root / "private"
    private.mkdir(mode=0o700)
    with ExitStack() as stack:
        chat = Chat(layer.Committee(stack, layer.ROOT.parents[1], private, private / "public"))
        path = root / "chat.sock"
        with Server(str(path), Handler) as server:
            server.chat = chat
            os.chmod(path, 0o660)
            threading.Thread(target=chat.run, daemon=True).start()
            server.serve_forever()


if __name__ == "__main__":
    main()
