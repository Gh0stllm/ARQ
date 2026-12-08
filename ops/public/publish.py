"""Project committed ARQ receipts and public ledger state into the RPC read directory."""
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import time
from proof_archive import unpack, read_cert

STATE = Path(os.environ.get("ARQ_STATE", "/var/lib/arq-chain"))
VIEW = Path(os.environ.get("ARQ_VIEW", "/var/lib/arq-public/view"))
NODE = Path(os.environ.get("ARQ_BIN", "/opt/arq-chain/bin")) / "arq-node"
CHAIN = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
MAGIC = b"ARQ_LOCAL_COMMIT_V1"
ACTIONS = ("register", "transfer", "deploy", "call", "rotate", "bond", "unbond", "evidence",
           "wgh0st-register", "wgh0st-transfer", "wgh0st-burn")


def put(path, data):
    tmp = path.with_suffix(".next")
    tmp.write_bytes(data)
    tmp.replace(path)


def put_archive(path, cert):
    # Sync this inode before it can become a validator's read-only history.
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            f.write(cert)
            f.flush()
            os.fchmod(f.fileno(), 0o440)
            os.fsync(f.fileno())
            os.replace(tmp, path)
            fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            tmp.unlink(missing_ok=True)


def record(h):
    rd = STATE / "rounds" / str(h)
    data = (rd/"candidate.tx").read_bytes()
    tid = hashlib.sha3_256(data).hexdigest()
    receipt = json.loads((STATE/"receipts"/tid).read_bytes())
    cert = read_cert(STATE/"val-0/blocks"/str(h))
    height, rnd, size = struct.unpack_from("<QQI", cert, len(MAGIC))
    start = len(MAGIC)+20
    empty = h >= 5 and data.startswith(b"ARQ_EMPTY_BLOCK_V1")
    deposit_tag = b"ARQ_GH0ST_DEPOSIT_V1"
    fast_deposit = data.startswith(deposit_tag+b"\x02") and len(data)==len(deposit_tag)+81
    deposit = h >= 5 and data.startswith(deposit_tag) and (len(data)==len(deposit_tag)+32 or fast_deposit)
    if (not cert.startswith(MAGIC if h < 4 else b"ARQ_LOCAL_COMMIT_V2") or height != h or cert[start:start+size] != data
            or receipt["tx"] != tid or int(receipt["height"]) != h or receipt["chain"] != CHAIN
            or (not empty and not deposit and data[2:34].hex() != CHAIN)):
        raise ValueError("Committed archive and receipt disagree")
    votes = cert[start+size]
    if not 3 <= votes <= 4:
        raise ValueError("Malformed archived certificate")
    tag = None if empty or deposit else data[114]
    recipient = data[115:147].hex() if tag in (1,3) else receipt.get("deployed") or None
    amount = str(int.from_bytes(data[147:163], "little")) if tag in (1,3) else None
    row = dict(chain=CHAIN, height=h, tx=tid, sender=None if empty or deposit else data[34:66].hex(), recipient=recipient,
                amount=amount, action="empty" if empty else "wgh0st-deposit" if deposit else ACTIONS[tag], root=receipt["root"], fee=receipt["gas"],
                success=receipt["success"]=="true", votes=votes)

    if deposit:
        row.update(asset="wGH0ST",amount="1000000000000000",
                   recipient="609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73",
                   proof_digest=data[-32:].hex())
        if fast_deposit:
            fields=data[len(deposit_tag)+1:]
            row.update(recipient=fields[:32].hex(),amount=str(int.from_bytes(fields[32:48],"little")),robinhood_escrow="0xda369b5a2109441e9d74d9e909c65d0a661ee609")
    if tag in (8, 9, 10):
        row.update(asset="wGH0ST", fee_asset="wGH0ST", robinhood_escrow="0x"+data[115:135].hex())
        if tag == 9:
            row.update(recipient=data[135:167].hex(),amount=str(int.from_bytes(data[167:183],"little")))
        elif tag == 10:
            row.update(robinhood_recipient="0x"+data[135:155].hex(),amount=str(int.from_bytes(data[155:171],"little")))
    if h >= 4:
        envelope, proofs = unpack(cert, h)
        if envelope != data:
            raise ValueError("Envelope differs from archived body")
        domain = b"ARQ_CAT5_BLOCK_V1"
        roster = "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a"
        previous = json.loads((VIEW/"blocks"/f"{h-1}.json").read_bytes())
        if empty:
            expected = b"ARQ_EMPTY_BLOCK_V1" + bytes.fromhex(CHAIN) + struct.pack("<Q",h) + bytes.fromhex(previous["root"])
            if data != expected or row["fee"] != "0" or not row["success"]:
                raise ValueError("Malformed empty proposal")
            row.update(tx=None, body_id=tid)
        row["transaction_count"] = 0 if empty else 1
        row["proposed_at_unix"] = (rd/"receipt.json").stat().st_mtime
        prefix = (domain + bytes.fromhex(CHAIN + roster) + struct.pack("<QQ", h, rnd)
                  + bytes.fromhex(previous["root"] + tid + row["root"])
                  + struct.pack("<QB", int(row["fee"]), row["success"]))
        if any(not vote.startswith(prefix + bytes([seat])) for seat,vote in proofs.items()):
            raise ValueError("Inconsistent Category 5 vote")
        # The explorer extracts the original signed wire bytes from this archive.
        put_archive(VIEW/"archives"/f"{h}.commit", cert)
        row.update(profile=domain.decode(), seats=sorted(proofs),
                   archive_sha256=hashlib.sha256(cert).hexdigest())
    return row


def refresh():
    source = STATE/"val-0/db/snapshot"
    stamp = source.stat()
    token = (stamp.st_ino,stamp.st_mtime_ns,stamp.st_size)
    if token == refresh.last:
        return
    with tempfile.TemporaryDirectory() as tmp:
        snapshot = Path(tmp)/"snapshot"
        snapshot.write_bytes(source.read_bytes())
        status = subprocess.check_output([NODE,"status",tmp],text=True,timeout=10)
        info = dict(field.split("=",1) for field in status.split())
        h = int(info["height"])
        if info["chain"] != CHAIN: raise ValueError("Unexpected chain")
        head_file = VIEW/"head.json"
        old = json.loads(head_file.read_bytes()) if head_file.exists() else None
        if old and (old["height"] > h or old["chain"] != CHAIN):
            raise ValueError("Public projection ahead of source")
        previous = old["height"] if old else 0
        for height in range(previous+1,h+1):
            row = record(height)
            body = json.dumps(row).encode()
            put(VIEW/"blocks"/f"{height}.json",body)
            if row["tx"]:
                put(VIEW/"tx"/(row["tx"]+".json"),body)
        if h and json.loads((VIEW/"blocks"/f"{h}.json").read_bytes())["root"] != info["root"]:
            raise ValueError("Snapshot root mismatch")
        put(VIEW/"snapshot", snapshot.read_bytes())
        put(head_file,json.dumps(dict(chain=CHAIN,height=h,root=info["root"],fees=info["fees"],
                                      symbol="ARQ",decimals=9,category5_from_height=4,idle_block_target_seconds=5)).encode())
        refresh.last=token


refresh.last=None
if __name__=="__main__":
    for subdir in ("blocks","tx","archives"): (VIEW/subdir).mkdir(parents=True,exist_ok=True)
    while True:
        try: refresh()
        except FileNotFoundError: pass  # Commit may precede publication of the receipt.
        time.sleep(.4)
