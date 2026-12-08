"""Discover confirmed return burns for the enrolled Robinhood lockbox."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen

origin = "https://vmi3773799.contaboserver.net/v1"
chain = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
escrow = "a3ef5fe23a59ffcff0deca6f89ae3403058c7f44"
recipient = "8d6b11cfdf079e27c17e05cb7ea81235887691c6"
fast_escrow="da369b5a2109441e9d74d9e909c65d0a661ee609"
state, key = map(Path, sys.argv[1:])
state.mkdir(mode=0o700, parents=True, exist_ok=True)
def fetch(route, limit=1024*1024):
    with urlopen(origin+route, timeout=20) as r:
        data=r.read(limit+1)
    if len(data)>limit:
        raise ValueError("Oversize bridge response")
    return data

def persist(file, data):
    with tempfile.NamedTemporaryFile(dir=file.parent,delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name,file)
    fd=os.open(file.parent,os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)

def handle(row):
    route=row["robinhood_escrow"][2:].lower()
    target=row["robinhood_recipient"][2:].lower()
    if route not in (escrow,fast_escrow) or (route==escrow and target!=recipient): raise ValueError("unexpected route")
    h=row["height"]
    prefix=f"/blocks/{h}/finality/"
    cert=fetch(prefix+"certificate.bin",220000)
    wire=fetch(prefix+"envelope.bin",3481)
    if not (len(wire)==3481 and wire[114]==10 and wire[115:135].hex()==route
            and wire[135:155].hex()==target and wire[2:34].hex()==chain
            and hashlib.sha3_256(wire).hexdigest()==row["tx"]
            and hashlib.sha256(cert).hexdigest()==row["archive_sha256"]
            and str(int.from_bytes(wire[155:171],"little"))==row["amount"]):
        raise ValueError("Return transaction or certificate mismatch")
    job=state/row["tx"]
    job.mkdir(mode=0o700,exist_ok=True)
    persist(job/"certificate.bin",cert)
    persist(job/"burn.bin",wire)
    with (job/"receipts.log").open("a") as log:
        subprocess.run(["node",str(Path(__file__).with_name("relay-return.mjs")),str(job/"certificate.bin"),
                        str(job/"burn.bin"),str(key.parent/"relayer-journal"),str(key),"0x"+target,
                        row["amount"]]+(["advance-only"] if route==fast_escrow else []),stdout=log,stderr=subprocess.STDOUT,check=True)

cursor=state/"next-height"
# Block 4823 has its own tracked payment. Start immediately after it.
height=int(cursor.read_text()) if cursor.exists() else 4824
lockdir=key.parent/"relayer-journal"
with (lockdir/"relayer.lock").open("a") as lock:
    try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError: sys.exit(0)
    head=json.loads(fetch("/status"))
    if head["chain"]!=chain: raise ValueError("Wrong ARQ chain")
    while height<=head["height"]:
        end=min(height+99,head["height"])
        rows=json.loads(fetch(f"/blocks?limit={end-height+1}&before={end+1}"))["blocks"][::-1]
        if [r["height"] for r in rows]!=list(range(height,end+1)): raise ValueError("ARQ history gap")
        for row in rows:
            if row["chain"]!=chain: raise ValueError("Wrong ARQ chain")
            if row.get("success") and row.get("action")=="wgh0st-burn" and row.get("robinhood_escrow","").lower() in ("0x"+escrow,"0x"+fast_escrow):
                handle(row)
            height+=1
        persist(cursor,str(height).encode())
