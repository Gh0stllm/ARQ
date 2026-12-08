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
            elif isinstance(exc,ValueError) or str(exc).startswith("arq-node:") and "busy" not in str(exc):
                return 422, {"error":"Envelope rejected by ARQ preflight","tx":tid}
            else: return 503, {"error":"Admission temporarily unavailable; check transaction ID","tx":tid}
    return 200,json.loads((STATE/"receipts"/tid).read_text())


if __name__=="__main__":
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
