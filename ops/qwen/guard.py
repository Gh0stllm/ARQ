"""Read-only monitor. The transient load unit is bound to the lifetime of this service."""
import hashlib
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import time

BASE = Path(__file__).resolve().parent
sys.path.insert(0, "/opt/arq-public" if str(BASE).startswith("/opt/arq-qwen/") else str(BASE.parent / "public"))
from proof_archive import read_cert, unpack, profile

VIEW = Path("/var/lib/arq-public/view")
CHAIN = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
ROSTER = "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def row(h):
    path = VIEW / "blocks" / f"{h}.json"
    with path.open("rb") as f:
        return json.load(f), os.fstat(f.fileno()).st_mtime


def verify(h, previous):
    d, published = row(h)
    total,minimum,roster,anchor = profile(h)
    seats=d["seats"]
    require(d["height"] == h and d["chain"] == CHAIN and d["profile"] == "ARQ_CAT5_BLOCK_V1"
            and ((total==4 and seats==[0,1,2,3] and d["votes"]==4)
                 or (total==12 and d.get("validator_count")==12 and d.get("quorum")==8
                     and d.get("roster")==roster and minimum<=d["votes"]<=12
                     and minimum<=len(seats)<=12 and (not anchor or previous[0]["root"]==anchor))), "unexpected mainnet profile")
    cert = read_cert(VIEW / "archives" / f"{h}.commit")
    require(hashlib.sha256(cert).hexdigest() == d["archive_sha256"], "archive mismatch")
    body, votes = unpack(cert, h)
    require(sorted(votes)==seats and cert[39+len(body)]==d["votes"],"wrong signer list")
    expected = (bytes.fromhex(CHAIN + roster) + struct.pack("<Q", h) + cert[27:35]
                + bytes.fromhex(previous[0]["root"]) + hashlib.sha3_256(body).digest()
                + bytes.fromhex(d["root"]) + struct.pack("<QB", int(d["fee"]), d["success"]))
    command = (["mainnet","/opt/arq-cat5/public"] if total==4 else
               ["successor","/opt/arq-cat5/successor-category.bin",str(len(votes))])
    subprocess.run([BASE / "ai-certificate", *command],
                   input=expected + b"".join(votes[i] for i in seats), check=True, timeout=1.5)
    interval = d["proposed_at_unix"] - previous[0]["proposed_at_unix"]
    lag = published - d["proposed_at_unix"]
    gap = published - previous[1]
    print(json.dumps(dict(event="block", height=h, root=d["root"], archive=d["archive_sha256"],
                          votes=len(votes), interval=round(interval, 5), lag=round(lag, 5),
                          gap=round(gap, 5), published=published)), flush=True)
    require(4.5 <= interval <= 5.5 and 0 <= lag < 4.85 and 0 < gap < 7, "timing guard")
    return d, published


def notify(payload):
    addr = os.environ["NOTIFY_SOCKET"]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
        s.sendto(payload, "\0" + addr[1:] if addr.startswith("@") else addr)


def head():
    state = json.loads((VIEW / "head.json").read_bytes())
    require(state["chain"] == CHAIN, "chain mismatch")
    return state["height"]


def public_block(last):
    d = last[0]
    entries = d.get("transactions", []) if d.get("tx") is None else [d]
    total,_,roster,_=profile(d["height"])
    return dict(height=d["height"], root=d["root"], archive=d["archive_sha256"],
                validator_count=total,roster=roster,signers=d.get("seats",[]),
                count=d["transaction_count"], votes=d["votes"],
                txs=[dict(hash=e["tx"], action=e["action"]) for e in entries[:3] if e.get("tx")])


def monitor():
    h = head() - 12
    last = row(h)
    ready = False
    while True:
        tip = head()
        require(tip >= h, "head moved backwards")
        changed = h < tip
        while h < tip:
            h += 1
            last = verify(h, last)
        require(-0.1 <= time.time() - last[1] < 7, "stale published head")
        if os.environ.get("QWEN_HEALTH"):
            path = Path(os.environ["QWEN_HEALTH"])
            if not ready or changed:
                tmp = path.with_suffix(".next")
                tmp.write_text(json.dumps(dict(height=h, published=last[1], checked=time.monotonic(),
                                               block=public_block(last))))
                tmp.replace(path)
        notify(b"WATCHDOG=1" if ready else b"READY=1\nWATCHDOG=1")
        ready = True
        time.sleep(0.2)


if __name__ == "__main__":
    monitor()
