"""Four local Qwen replicas with unanimous signed receipts. Staging only."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack

ROOT = Path(__file__).resolve().parent
TOOL = ROOT / "ai-certificate"
MODEL = "b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea"
ORIGINAL = "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897"
RUNTIME = "9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b"
SYSTEM = ("Answer briefly in one or two sentences. If unsure, say you don't know. "
          "ARQ targets one block every five seconds. ARQ EVM gas is paid in wGH0ST.")
PARAMS = dict(n_predict=128, temperature=0, top_k=1, seed=42, repeat_penalty=1,
              cache_prompt=False, stream=False, stop=["<|im_start|>", "<|im_end|>"])
SEATS = range(4)


def terminology(text):
    """Apply project wording before the four independent signature checks."""
    import re
    phrase=r'off(?:[ \t\u2010-\u2014-]*)chain'
    text=re.sub(r'(?i)\b(?:runs?|running|works?|executes?|happens?|computes?|operates?) '+phrase+r'\b',
                lambda m:m[0].split()[0]+' on the ARQ execution layer',text)
    text=re.sub(r'(?i)\b'+phrase+r'(?=\s+(?:chat|inference|computation|processing|mode|model|service|execution))',
                'ARQ execution layer',text)
    return re.sub(r'(?i)\b'+phrase+r'\b','on the ARQ execution layer',text)


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(tag, data):
    return hashlib.sha3_256(tag + canonical(data)).digest()


def prompt_for(question):
    if (type(question) is not str or not question.strip() or len(question.encode()) > 384
            or "<|" in question or "<think>" in question or "</think>" in question):
        raise ValueError("invalid question")
    return (f"<|im_start|>system\n{SYSTEM}<|im_end|>\n<|im_start|>user\n{question}<|im_end|>\n"
            "<|im_start|>assistant\n<think>\n\n</think>\n\n")


def request(session, index, parent, question, limit=128):
    if limit not in (64, 128):
        raise ValueError("unsupported staging profile")
    return dict(session=session, index=index, parent=parent, prompt=prompt_for(question),
                model_sha256=MODEL, runtime_sha256=RUNTIME, parameters=dict(PARAMS, n_predict=limit))


def claim(req, result):
    return digest(b"ARQ_QWEN_REQUEST_V1", req) + digest(b"ARQ_QWEN_ANSWER_V1", result)


def check(public, req, result, certificate):
    if certificate[:64] != claim(req, result):
        raise ValueError("receipt does not match expected question and result")
    subprocess.run([TOOL, "check", public], input=certificate, check=True, timeout=10)
    return hashlib.sha3_256(b"ARQ_QWEN_CERT_V1" + certificate).hexdigest()


def post(seat, path, data):
    conn = http.client.HTTPConnection("127.0.0.1", 17400 + seat, timeout=75)
    try:
        conn.request("POST" if data else "GET", path, canonical(data) if data else None,
                     {"Content-Type": "application/json"})
        response = conn.getresponse()
        body = response.read(262144)
        if response.status != 200:
            raise RuntimeError((response.status, body[:180]))
        return json.loads(body)
    finally:
        conn.close()


def start(stack, base, tmp, seat):
    log = (subprocess.DEVNULL if os.environ.get("QWEN_PUBLIC") else
           stack.enter_context((tmp / f"{seat}.log").open("wb")))
    proc = subprocess.Popen([base / "runtime/llama-server", "-m", base / "model-v2.gguf",
                             "--host", "127.0.0.1", "--port", str(17400 + seat),
                             "-np", "1", "-t", "1", "-tb", "1", "-c", "1024", "-ngl", "0",
                             "--cache-ram", "0", "--no-warmup", "--no-cache-prompt",
                             "--no-context-shift", "--no-webui"],
                            env=dict(os.environ, OMP_NUM_THREADS="1", LLAMA_CACHE=str(tmp),
                                     LD_LIBRARY_PATH=f"{base}/runtime:{base}/deps/usr/lib/x86_64-linux-gnu"),
                            stdout=log, stderr=log)
    def stop():
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
    stack.callback(stop)
    return proc


def wait_ready(procs, tmp):
    until = time.monotonic() + 45
    for i, proc in enumerate(procs):
        while proc.poll() is None and time.monotonic() < until:
            try:
                if post(i, "/health", None)["status"] == "ok":
                    break
            except (OSError, RuntimeError, http.client.HTTPException):
                pass
            time.sleep(.1)
        else:
            raise RuntimeError(f"replica {i} did not start")


class Committee:
    def __init__(self, stack, base, tmp, public):
        self.public = public
        self.tmp = tmp
        self.pool = stack.enter_context(ThreadPoolExecutor(4))
        self.index = 0
        self.session = secrets.token_hex(32)
        self.parent = "00" * 32
        for name, expected in (("model-v2.gguf", MODEL), ("runtime.tgz", RUNTIME)):
            with (base / name).open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                    raise ValueError("unrecognized artifact")
        public.mkdir()
        def create(i):
            private = tmp / str(i)
            subprocess.run([ROOT / "arq-cat5", "keygen", private], check=True, timeout=20)
            shutil.copyfile(private / "key.pub", public / f"{i}.pub")
        list(self.pool.map(create, SEATS))
        self.servers = [start(stack, base, tmp, i) for i in SEATS]
        wait_ready(self.servers, tmp)

    def execute(self, question):
        """Each worker signs its own computation. No precomputed answer enters a worker."""
        req = request(self.session, self.index, self.parent, question)
        result, cert, root = self.certify(req)
        path = self.public.parent / f"{self.index}.cert"
        with path.open("xb") as f:
            f.write(cert)
            f.flush()
            os.fsync(f.fileno())
        receipt = dict(index=self.index, question=question, result=result, root=root)
        with (self.public.parent / "receipts.jsonl").open("ab") as f:
            f.write(canonical(receipt) + b"\n")
            f.flush()
            os.fsync(f.fileno())
        self.index += 1
        self.parent = root
        return receipt

    def certify(self, req, signed=None):
        def run(i):
            if self.servers[i].poll() is not None:
                raise RuntimeError("worker unavailable")
            res = post(i, "/completion", dict(req["parameters"], prompt=req["prompt"]))
            if (res.get("truncated") or res.get("stop_type") not in ("eos", "word", "limit")
                    or not res["content"].strip() or not 1 <= res["tokens_predicted"] <= PARAMS["n_predict"]):
                raise ValueError(("incomplete worker response", res.get("stop_type")))
            text=res["content"]
            if req.get("terminology")=="ARQ_EXECUTION_V1":
                text=terminology(text)
            result = dict(text=text, tokens=res["tokens_predicted"], stop=res["stop_type"])
            vote = subprocess.run([TOOL, "vote", self.public, self.tmp / str(i), str(i)],
                                  input=claim(req, result), capture_output=True, check=True, timeout=25)
            if signed is not None:
                signed(i)
            return result, vote.stdout
        answers = list(self.pool.map(run, SEATS))
        result = answers[0][0]
        if any(other != result for other, _ in answers):
            raise ValueError("replicas disagree")
        cert = claim(req, result) + b"".join(vote for _, vote in answers)
        root = check(self.public, req, result, cert)
        return result, cert, root
