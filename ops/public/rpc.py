from proof_archive import proof_part
import shutil
import sqlite3
import json, os, re, socket, struct, subprocess, tempfile, threading
from pathlib import Path

VIEW   = Path(os.environ.get("ARQ_VIEW","/var/lib/arq-public/view"))
ARQ = os.environ.get("ARQ_NODE",str(Path(os.environ.get("ARQ_BIN","/opt/arq-chain/bin")) / "arq-node"))
SOCK   = "/run/arq-admission/input.sock"
HEX64  = re.compile(r'^[0-9a-f]{64}$')

_acct_cache = {}
_acct_lock  = threading.Lock()

def _json(start, code, obj):
    body = json.dumps(obj, separators=(',',':')).encode()
    start(f"{code} {'OK' if code==200 else 'Error'}",
          [("Content-Type","application/json"),
           ("Cache-Control","no-store"),
           ("Content-Length",str(len(body)))])
    return [body]

def _err(start, code, msg):
    return _json(start, code, {"error": msg})

def _head():
    with open(VIEW/"head.json") as f:
        return json.load(f)

def _read_view(rel):
    p = (VIEW / rel).resolve()
    if not str(p).startswith(str(VIEW.resolve())):
        raise PermissionError
    with open(p) as f:
        return json.load(f)

def _transaction(tid):
    try:
        return _read_view(f"tx/{tid}.json")
    except FileNotFoundError:
        path = VIEW/"batches.sqlite"
        if not path.is_file():
            raise
        db = sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)
        try:
            row = db.execute("SELECT entry FROM transfers WHERE id=?",(bytes.fromhex(tid),)).fetchone()
            if row is None:
                raise FileNotFoundError()
            return json.loads(row[0])
        finally:
            db.close()


def _account(address):
    head = _head()
    pub_height = int(head["height"])
    cache_key  = (address, pub_height)
    with _acct_lock:
        if cache_key in _acct_cache:
            return _acct_cache[cache_key]

    with tempfile.TemporaryDirectory() as tmp:
        snap_link = os.path.join(tmp, "snapshot")
        view_snap = str(VIEW / "snapshot")
        shutil.copyfile(view_snap, snap_link)
        def query(command, *args):
            r = subprocess.run([ARQ, command, tmp, *args], capture_output=True, text=True, timeout=8)
            if r.returncode:
                if command == "account" and "unknown account" in r.stderr:
                    return None
                raise RuntimeError("Ledger query failed")
            return dict(field.split("=",1) for field in r.stdout.split() if "=" in field)

        st = query("status")
        if st["chain"] != head["chain"] or st["height"] != str(pub_height) or st["root"] != head["root"]:
            raise RuntimeError("Snapshot changed")
        ac = query("account",address)
        wrapped = query("wrapped-balance",address)
    result = dict(chain=head["chain"], height=pub_height, root=head["root"], address=address,
                  instant_balance=wrapped.get("instant_balance","0"), instant_escrow=wrapped.get("instant_escrow",""),
                  wrapped_balance=wrapped["wrapped_balance"], wrapped_escrow=wrapped["wrapped_escrow"], balance=ac["balance"] if ac else "0", nonce=ac["nonce"] if ac else "0",
                  version=ac["version"] if ac else "0", registered=bool(ac and ac["policy"] != "None"))

    with _acct_lock:
        if len(_acct_cache) > 512:
            _acct_cache.clear()
        _acct_cache[cache_key] = result
    return result

def _submit_tx(data):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(85)
    s.connect(SOCK)
    s.sendall(struct.pack("!I", len(data)) + data)
    s.shutdown(socket.SHUT_WR)
    buf = b""
    while len(buf) < 524288:
        chunk = s.recv(4096)
        if not chunk: break
        buf += chunk
    s.close()
    return json.loads(buf.decode())

PARTICIPATION = Path("/run/arq-participation")


def application(environ, start_response):
    method = environ.get("REQUEST_METHOD","")
    path   = environ.get("PATH_INFO","")
    try:
        if path=="/v1/participation" and method=="GET":
            with (PARTICIPATION/"latest.json").open("rb") as f:
                payload=json.loads(f.read(32768))
            if not payload["blocks"] or len(payload["blocks"])>32:
                return _err(start_response,503,"No observations")
            return _json(start_response,200,payload)
        vote=re.fullmatch(r"/v1/participation/([1-9][0-9]{0,14})/([0-9]|1[01])\.vote",path)
        if vote and method=="GET":
            h,i=vote.groups()
            with (PARTICIPATION/f"{h}-{i}.vote").open("rb") as f:
                data=f.read(34623)
            if (len(data)!=34622 or data[202]!=int(i) or data[:17]!=b"ARQ_CAT5_BLOCK_V1"
                    or int.from_bytes(data[81:89],"little")!=int(h)):
                return _err(start_response,503,"Incomplete observation")
            start_response("200 OK",[("Content-Type","application/octet-stream"),
                           ("Content-Length",str(len(data))),("Cache-Control","no-store")])
            return [data]
        if path=="/evm/rpc" and method=="POST":
            import evm_rpc
            return _json(start_response,200,evm_rpc.respond(environ,VIEW,_submit_tx))
        m=re.fullmatch(r"/v1/inference/(latest|(?:gemma|phi)-(?:latest|part-[0-9]{1,4})|(?:v2-)?part-[0-9]{1,2}|[0-9a-f]{64}-[0-9]{1,3})",path)
        if m and method=="GET":
            try:
                step=_read_view("inference/"+m.group(1)+".json")
                if step["height"]>_head()["height"]:raise FileNotFoundError
                b=_read_view(f"blocks/{step['height']}.json")
                key=m.group(1)
                field="qwen_execution"
                if key.startswith(("gemma-","phi-")):
                    field="model_archive"
                    name=step["name"]
                    if key not in (name+"-latest",name+"-part-"+str(step["part"])):
                        return _err(start_response,503,"Wrong weight index")
                if dict(b[field],height=b["height"],body_id=b["body_id"],root=b["root"])!=step:
                    return _err(start_response,503,"Inconsistent inference index")
                return _json(start_response,200,step)
            except FileNotFoundError:
                return _err(start_response,404,"No published inference")
        m=re.fullmatch(r"/v1/qwen/([0-9a-f]{64}|latest)",path)
        if m and method=="GET":
            key=m.group(1)
            try:
                proof=_read_view(f"qwen/{key}.json")
                if key=="latest":
                    key=proof["receipt"]
                height=proof["height"]
                if height>_head()["height"]:
                    raise FileNotFoundError
                b=_read_view(f"blocks/{height}.json")
                if (b["body_id"]!=proof["body_id"] or b["qwen"]["root"]!=proof["root"]
                        or b["qwen"]["receipts"][proof["index"]]!=key or proof["receipt"]!=key):
                    return _err(start_response,503,"Inconsistent receipt index")
                return _json(start_response,200,proof)
            except FileNotFoundError:
                return _err(start_response,404,"No published inclusion path")
        # GET /v1/status
        if path == "/v1/status" and method == "GET":
            import time
            import evm_rpc
            current=dict(_head(),bridge_paused=evm_rpc.bridge_paused())
            try:
                event=_read_view("pending-ai.json")
                if event["height"]==current["height"]+1 and event["expires"]>time.time():
                    current["pending_ai"]=event
            except (OSError,KeyError,ValueError):
                pass
            return _json(start_response, 200, current)

        # GET /v1/blocks
        if path == "/v1/blocks" and method == "GET":
            qs     = environ.get("QUERY_STRING","")
            params = dict(p.split("=",1) for p in qs.split("&") if "=" in p)
            limit = int(params.get("limit","25"))
            if not 1 <= limit <= 100: return _err(start_response,400,"limit must be 1..100")
            head   = _head()
            top    = int(head["height"])
            before = int(params.get("before", top+1))
            start  = min(before-1, top)
            blocks = []
            for h in range(start, max(start-limit, 0), -1):
                if h < 1: break
                try:
                    blocks.append(_read_view(f"blocks/{h}.summary"))
                except FileNotFoundError:
                    blocks.append(_read_view(f"blocks/{h}.json"))
            return _json(start_response, 200, {"blocks": blocks, "height": top})

        # GET /v1/blocks/<N>
        m = re.fullmatch(r'/v1/blocks/(\d{1,15})', path)
        if m and method == "GET":
            h    = int(m.group(1))
            head = _head()
            if h < 1 or h > int(head["height"]):
                return _err(start_response, 404, "not found")
            return _json(start_response, 200, _read_view(f"blocks/{h}.json"))

        # GET /v1/transactions/<hex64>
        m = re.fullmatch(r'/v1/transactions/([0-9a-f]{64})', path)
        if m and method == "GET":
            tid  = m.group(1)
            head = _head()
            data = _transaction(tid)
            if int(data.get("height", int(head["height"])+1)) > int(head["height"]):
                return _err(start_response, 404, "not found")
            return _json(start_response, 200, data)

        proof = re.fullmatch(r'/v1/finality/([0-9a-f]{64})/(receipt\.json|envelope\.bin|certificate\.bin|(?:[0-9]|1[01])\.vote)', path)
        block_proof = re.fullmatch(r'/v1/blocks/(\d{1,15})/finality/(receipt\.json|envelope\.bin|certificate\.bin|(?:[0-9]|1[01])\.vote)', path)
        if method == "GET" and (proof or block_proof):
            if block_proof:
                height, name = block_proof.groups()
                if not 4 <= int(height) <= _head()["height"]:
                    return _err(start_response, 404, "Proof unavailable")
                info = _read_view(f"blocks/{int(height)}.json")
                tid = info["tx"] or info["body_id"]
            else:
                tid, name = proof.groups()
                info = _transaction(tid)
                if "batch_id" in info:
                    block = _read_view(f'blocks/{int(info["height"])}.json')
                    if block.get("body_id") != info["batch_id"] or block["transactions"][info["index"]]["tx"] != tid:
                        return _err(start_response,503,"Batch mismatch")
                    info = block
                if info["height"] < 4 or info["height"] > _head()["height"]:
                    return _err(start_response, 404, "Proof unavailable")
            body = proof_part(VIEW, info, name)
            mime = "application/json" if name == "receipt.json" else "application/octet-stream"
            start_response("200 OK", [("Content-Type", mime), ("Content-Length", str(len(body))),
                                      ("Cache-Control","public, max-age=31536000, immutable")])
            return [body]

        # GET /v1/accounts/<hex64>
        m = re.fullmatch(r'/v1/accounts/([0-9a-f]{64})', path)
        if m and method == "GET":
            try:
                return _json(start_response, 200, _account(m.group(1)))
            except Exception:
                return _err(start_response, 503, "unavailable")

        # POST /v1/transactions
        if path == "/v1/transactions" and method == "POST":
            ct  = environ.get("CONTENT_TYPE","")
            if ct.split(";")[0].strip().lower() != "application/octet-stream":
                return _err(start_response, 415, "octet-stream required")
            cl = int(environ.get("CONTENT_LENGTH","0") or 0)
            if not 1 <= cl <= 60000:
                return _err(start_response, 400, "bad length")
            body = environ["wsgi.input"].read(cl)
            if len(body) != cl:
                return _err(start_response, 400, "incomplete")
            try:
                reply = _submit_tx(body)
                code  = int(reply["status"])
                return _json(start_response, code, reply["body"])
            except Exception:
                return _err(start_response, 503, "unavailable")

        return _err(start_response, 404, "Unknown RPC route")

    except FileNotFoundError:
        return _err(start_response,404,"Not found")
    except ValueError:
        return _err(start_response,400,"Invalid request")
    except Exception:
        return _err(start_response, 503, "Service unavailable")

