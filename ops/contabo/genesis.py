"""Prepare the immutable four-seat launch manifest and initialize five identical snapshots."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

def initialize(parent, target, tools, plan):
    if target.exists():
        raise FileExistsError(f"Refusing to initialize existing state at {target}")
    rows = plan["allocations"]
    if (plan["asset"] != "ARQ" or plan["validator_count"] != 4 or plan["decimals_proposed"] != 9
            or [r["role"] for r in rows] != ["treasury"]+[f"validator-{i}-operating" for i in range(1,5)]
            or [r["amount_arq"] for r in rows] != ["99600000"]+["100000"]*4
            or len(set(r["public_address"] for r in rows)) != 5
            or any(len(bytes.fromhex(r["public_address"])) != 32 for r in rows)):
        raise ValueError("Unexpected allocation plan")
    temp = Path(tempfile.mkdtemp(prefix=".initializing-",dir=parent))
    public = temp/"public"
    public.mkdir()
    for name in ("receipts","rounds"):
        (temp/name).mkdir()
    roster = []
    for i in range(4):
        seat = temp/f"val-{i}"
        seat.mkdir()
        member = {"seat":i,"weight":1}
        for role in ("peer","vote"):
            key = seat/(role+".arqkey")
            subprocess.run([tools/"arq-wallet","keygen","ml",key],check=True,stdout=subprocess.DEVNULL)
            pub = public/f"{role}-{i}"
            subprocess.run([tools/"arq-wallet","export-policy",key,pub],check=True)
            member[role] = pub.read_bytes().hex()
        roster.append(member)
    manifest = {"format":"ARQ_GENESIS_V1","network":"arq","decimals":9,"allocations":rows,
                "validator_roster":roster,"base_units_per_arq":1000000000}
    encoded = json.dumps(manifest,sort_keys=True,separators=(",",":")).encode()
    network = hashlib.sha3_256(b"ARQ_GENESIS_V1"+encoded).hexdigest()
    pairs=[v for r in rows for v in (r["public_address"],str(int(r["amount_arq"])*10**9))]
    chains={subprocess.check_output([tools/"arq-node","init",db,network,*pairs],text=True).strip()
            for db in [temp/"genesis"]+[temp/f"val-{i}/db" for i in range(4)]}
    if len(chains)!=1:
        raise ValueError("Genesis differs across replicas")
    manifest.update(network_id=network,chain_id=chains.pop())
    path=temp/"genesis.json"
    path.write_text(json.dumps(manifest,indent=2)+"\n")
    os.sync() if hasattr(os,"sync") else None
    temp.rename(target)
    fd=os.open(parent,os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)
    print("Initialized chain",manifest["chain_id"],flush=True)

if __name__=="__main__":
    target, tools, spec=map(Path,sys.argv[1:])
    os.umask(0o077)
    initialize(target.parent,target,tools,json.loads(spec.read_text()))
