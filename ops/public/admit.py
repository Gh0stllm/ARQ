"""Local-only admission for signed envelopes. The web process cannot read validator keys."""
import hashlib
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import tempfile
from fleet import submit, STATE

SOCK = Path("/run/arq-admission/input.sock")


# Only return known validation failures. Never expose request bytes, paths or stderr.
REJECTIONS = {
    "wrong return gas": "Return requires 136968 gas and an empty access list.",
    "expected 1 nano-wGH0ST per gas": "Set ARQ gas price to exactly 1 gwei.",
    "wrong return value": "Gateway value must match the payout plus 5981 nano-wGH0ST.",
    "wrong owner or nonce": "Account or nonce changed. Refresh the return quote.",
    "return in progress": "A return is pending. Check the next ARQ block.",
    "nonce too high": "Nonce is ahead of the confirmed ARQ account nonce.",
    "nonce too low": "Nonce was already used. Check ARQ activity before retrying.",
    "lack of funds": "Balance cannot cover the signed value and gas limit.",
    "insufficient funds": "Balance cannot cover the signed value and gas limit.",
    "missing return header": "Gateway requires the complete signed return data.",
    "return length": "Incomplete gateway data. Rebuild the return in GH0ST Wallet.",
    "wrong chain": "Expected ARQ EVM chain 1095913729.",
    "invalid signature": "Invalid EVM authorization.",
    "ML-DSA verification failed": "Return envelope signature mismatch.",
    "wGH0ST precision": "Use at most nine decimal places.",
}


def rejection(error):
    return next((text for fragment,text in REJECTIONS.items() if fragment in error),None)


def handle(conn):
    with conn.makefile("rb") as stream:
        raw = stream.read(4)
        if len(raw) != 4: raise ValueError("Missing envelope length")
        n, = struct.unpack("!I",raw)
        if not 1 <= n <= 60000: raise ValueError("Envelope length out of range")
        data = stream.read(n)
        if len(data)!=n: raise ValueError("Incomplete envelope")
    tid=hashlib.sha3_256(data).hexdigest()
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/"tx"
        f.write_bytes(data)
        try: submit(f)
        except BlockingIOError: return 503, {"error":"Another transaction is in progress","tx":tid}
        except (RuntimeError,ValueError) as exc:
            if (STATE/"receipts"/tid).exists(): pass
            elif str(exc)=="Bridge maintenance":
                return 503, {"error":"Bridge maintenance","tx":tid}
            elif data.startswith(b"ARQ_EVM_LIVE_V1") and (reason := rejection(str(exc))):
                print("EVM preflight rejected: "+reason,flush=True)
                return 422, {"error":reason,"tx":tid}
            elif isinstance(exc,ValueError) or str(exc).startswith("arq-node:") and "busy" not in str(exc):
                return 422, {"error":"Envelope rejected by ARQ preflight","tx":tid}
            else: return 503, {"error":"Admission temporarily unavailable; check transaction ID","tx":tid}
    return 200,json.loads((STATE/"receipts"/tid).read_text())


if __name__=="__main__":
    import sys
    if sys.argv[1:]==['--successor']:
        from successor_admission import submit
        from proof_archive import ACTIVATION
        if ACTIVATION is None:
            raise SystemExit('Missing pinned successor release')
    elif sys.argv[1:]:
        raise SystemExit('Unexpected admission arguments')
    SOCK.unlink(missing_ok=True)
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as server:
        server.bind(str(SOCK))
        os.chmod(SOCK,0o660)
        server.listen(4)
        while True:
            conn,_=server.accept()
            with conn:
                conn.settimeout(5)
                try: status,body=handle(conn)
                except (TimeoutError,ValueError): status,body=400,{"error":"Invalid request"}
                except (OSError,subprocess.SubprocessError): status,body=503,{"error":"Service unavailable"}
                try: conn.sendall(json.dumps(dict(status=status,body=body)).encode())
                except OSError: pass
