"""Project committed ARQ receipts and public ledger state into the RPC read directory."""
import hashlib
import json
import os
from pathlib import Path
import struct
import sqlite3
import subprocess
import tempfile
import time
from proof_archive import unpack, read_cert, profile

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
    # A recovering validator may only have the certificate and reconstructed receipt.
    successor = profile(h)[0] == 12
    if successor:
        from proof_archive import successor_record
        data,receipt,cert,stamp = successor_record(STATE,h,CHAIN)
    else:
        data = (rd/"candidate.tx").read_bytes()
        stamp = rd/"receipt.json"
    signed = data
    attachment = None
    if data.startswith(b"ARQ_QWEN_PAY_1"):
        import qwen_live
        data,attachment=qwen_live.unpack(signed,h)
    tid = hashlib.sha3_256(signed).hexdigest()
    if not successor:
        receipt = json.loads((STATE/"receipts"/tid).read_bytes())
    execution = None
    if signed.startswith(b"ARQ_QWEN_STEP_2"):
        import qwen_execution
        data,execution=qwen_execution.split(signed,CHAIN,h,receipt)
    if not successor:
        cert = read_cert(STATE/"val-0/blocks"/str(h))
    height, rnd, size = struct.unpack_from("<QQI", cert, len(MAGIC))
    start = len(MAGIC)+20
    empty = h >= 5 and data.startswith(b"ARQ_EMPTY_BLOCK_V1")
    evm = h>53994 and data.startswith(b"ARQ_EVM_LIVE_V1")
    model = data.startswith(b"ARQ_GPT2_BATCH_V1")
    large = model or data.startswith(b"ARQ_TRANSFER_BATCH_V2")
    batch_tag = b"ARQ_TRANSFER_BATCH_V2" if large else b"ARQ_TRANSFER_BATCH_V1"
    if model:
        batch_tag = b"ARQ_GPT2_BATCH_V1"
    batch = h >= 5 and data.startswith(batch_tag)
    deposit_tag = b"ARQ_GH0ST_DEPOSIT_V1"
    fast_deposit = data.startswith(deposit_tag+b"\x02") and len(data)==len(deposit_tag)+81
    instant_box = data[len(deposit_tag)+1:len(deposit_tag)+21].hex()
    instant_deposit = instant_box in ("06749a7162b0de81ff6d28466b6f58428778a01a","832702ba2a6f584dd1fbb8c6659b766fb192a348") and data.startswith(deposit_tag+b"\x03"+bytes.fromhex(instant_box)) and len(data)==len(deposit_tag)+101 and profile(h)[0]==12
    deposit = h >= 5 and data.startswith(deposit_tag) and (len(data)==len(deposit_tag)+32 or fast_deposit or instant_deposit)
    if (not cert.startswith(MAGIC if h < 4 else b"ARQ_LOCAL_COMMIT_V2") or height != h or cert[start:start+size] != signed
            or receipt["tx"] != tid or int(receipt["height"]) != h or receipt["chain"] != CHAIN
            or (not empty and not deposit and not batch and not evm and data[2:34].hex() != CHAIN)):
        raise ValueError("Committed archive and receipt disagree")
    votes = cert[start+size]
    total, minimum, _, _ = profile(h)
    if not minimum <= votes <= total:
        raise ValueError("Malformed archived certificate")
    tag = None if empty or deposit or batch or evm else data[114]
    recipient = data[115:147].hex() if tag in (1,3) else receipt.get("deployed") or None
    amount = str(int.from_bytes(data[147:163], "little")) if tag in (1,3) else None
    row = dict(chain=CHAIN, height=h, tx=tid, sender=None if empty or deposit or batch or evm else data[34:66].hex(), recipient=recipient,
                amount=amount, action="evm" if evm else "transfer-batch" if batch else "empty" if empty else "wgh0st-deposit" if deposit else ACTIONS[tag], root=receipt["root"], fee=receipt["gas"],
                success=receipt["success"]=="true", votes=votes)

    if tag == 3 and recipient=="1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35" and data[167:].startswith(b"ARQ_GPT2_RUN_V1"):
        args = data[167:167+int.from_bytes(data[163:167],"little")]
        result = bytes.fromhex(receipt["output"])
        if row["success"] and result.startswith(b"ARQ_GPT2_OUTPUT_V1"):
            row.update(action="gpt2-inference", request=args.hex(), output=result.hex(),
                       result_commitment=hashlib.sha3_256(b"ARQ_GPT2_RESULT_V1"+args+result).hexdigest())
    if deposit:
        row.update(asset="wGH0ST",amount="1000000000000000",
                   recipient="609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73",
                   proof_digest=data[-32:].hex())
        if instant_deposit:
            fields=data[len(deposit_tag)+21:]
            row.update(recipient=fields[:32].hex(),amount=str(int.from_bytes(fields[32:48],"little")),robinhood_escrow="0x"+instant_box)
        if fast_deposit:
            fields=data[len(deposit_tag)+1:]
            row.update(recipient=fields[:32].hex(),amount=str(int.from_bytes(fields[32:48],"little")),robinhood_escrow="0xda369b5a2109441e9d74d9e909c65d0a661ee609")
    if evm:
        item = json.loads(bytes.fromhex(receipt["output"]))
        if int(item["gasUsed"],16)!=int(row["fee"]) or item["transaction"]["hash"]!=item["transactionHash"]:
            raise ValueError("EVM receipt mismatch")
        row.update(evm=item,asset="wGH0ST",fee_asset="wGH0ST",sender=item["from"],
                   recipient=item["to"],amount=str(int(item["transaction"]["value"],16)//10**9))
    if not evm and not empty and not deposit and tag not in (8, 9, 10):
        row["fee_asset"] = subprocess.check_output([NODE, "fee-asset", CHAIN, str(h)], text=True, timeout=5).strip()
    if tag in (8, 9, 10):
        row.update(asset="wGH0ST", fee_asset="wGH0ST", robinhood_escrow="0x"+data[115:135].hex())
        if tag == 9:
            row.update(recipient=data[135:167].hex(),amount=str(int.from_bytes(data[167:183],"little")))
        elif tag == 10:
            row.update(robinhood_recipient="0x"+data[135:155].hex(),amount=str(int.from_bytes(data[155:171],"little")))
    if h >= 4:
        envelope, proofs = unpack(cert, h)
        if envelope != signed:
            raise ValueError("Envelope differs from archived body")
        domain = b"ARQ_CAT5_BLOCK_V1"
        seats, threshold, roster, anchor = profile(h)
        previous = json.loads((VIEW/"blocks"/f"{h-1}.json").read_bytes())
        if anchor and previous['root'] != anchor:
            raise ValueError("Activation parent mismatch")
        if seats == 12:
            row.update(validator_count=seats, quorum=threshold, roster=roster)
        if empty:
            expected = b"ARQ_EMPTY_BLOCK_V1" + bytes.fromhex(CHAIN) + struct.pack("<Q",h) + bytes.fromhex(previous["root"])
            if data != expected or row["fee"] != "0" or not row["success"]:
                raise ValueError("Malformed empty proposal")
            row.update(tx=None, body_id=tid)
        row["transaction_count"] = 0 if empty else 1
        if batch:
            offset = len(batch_tag)
            width = 2 if large else 1
            count = int.from_bytes(data[offset:offset+width], "little")
            offset += width
            if not (1 <= count <= 96 if model else 4 <= count <= 10000 if large else 1 <= count <= 3):
                raise ValueError("invalid batch count")
            entries = []
            for index in range(count):
                size, = struct.unpack_from("<I", data, offset)
                offset += 4
                if not 163 <= size <= 60_000:
                    raise ValueError("invalid transfer length")
                raw = data[offset:offset + size]
                offset += size
                if len(raw) != size or size < 163 or raw[114] != (3 if model else 1) or raw[2:34].hex() != CHAIN:
                    raise ValueError("invalid certified batch transfer")
                sender = raw[34:66].hex()
                entries.append(dict(tx=hashlib.sha3_256(raw).hexdigest(), sender=sender, fee_asset=row["fee_asset"],
                                    recipient=raw[115:147].hex(), amount=str(int.from_bytes(raw[147:163], "little")),
                                    automated=sender=="5e345c8f282ddfd766aa7196db0dd6b79b8e8be3c329f42be2e88665ac54e10b",
                                    index=index, action="call" if model else "transfer", height=h, batch_id=tid, success=True))
            if offset != len(data):
                raise ValueError("trailing batch data")
            row.update(transactions=entries, transaction_count=count, body_id=tid, tx=None)
            if model:
                start_index = len(batch_tag) + 2 + 4 + 167
                row.update(action="gpt2-archive", first_chunk=int.from_bytes(data[start_index:start_index+4],"little"))
            if large:
                row["batch_version"] = 2
        row["proposed_at_unix"] = stamp.stat().st_mtime
        prefix = (domain + bytes.fromhex(CHAIN + roster) + struct.pack("<QQ", h, rnd)
                  + bytes.fromhex(previous["root"] + tid + row["root"])
                  + struct.pack("<QB", int(row["fee"]), row["success"]))
        if any(not vote.startswith(prefix + bytes([seat])) for seat,vote in proofs.items()):
            raise ValueError("Inconsistent Category 5 vote")
        # The explorer extracts the original signed wire bytes from this archive.
        put_archive(VIEW/"archives"/f"{h}.commit", cert)
        row.update(profile=domain.decode(), seats=sorted(proofs),
                   archive_sha256=hashlib.sha256(cert).hexdigest())
    if execution:
        if execution['parent']!=previous['root']:
            raise ValueError('Qwen parent mismatch')
        row['model_archive' if execution['kind']=='weights' else 'qwen_execution']=execution
    if attachment:
        import qwen_live
        row["qwen"]=attachment
        try:
            proof_paths=qwen_live.paths(rd,attachment)
        except (OSError,ValueError):
            # Missing auxiliary data must never stall publication of valid blocks.
            print("Qwen sidecar unavailable at height",h,flush=True)
        else:
            from ai_activity import lookup
            row["qwen"]["receipts"]=list(proof_paths)
            events=[event for key in proof_paths if (event:=lookup(key))]
            if events:row["ai_activity"]=events
            for key,branch in proof_paths.items():
                proof=dict(branch,height=h,receipt=key,count=attachment["count"],
                           root=attachment["root"],body_id=tid)
                put(VIEW/"qwen"/(key+".json"),json.dumps(proof).encode())
            put(VIEW/"qwen"/"latest.json",json.dumps(proof).encode())
    return row


def index_large(view, entries):
    # Commit once for each block instead of creating 10,000 tiny inodes.
    db = sqlite3.connect(view/"batches.sqlite")
    try:
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS transfers (id BLOB PRIMARY KEY, entry TEXT NOT NULL) WITHOUT ROWID")
            db.executemany("INSERT OR REPLACE INTO transfers VALUES (?,?)",
                           ((bytes.fromhex(t["tx"]), json.dumps(t,separators=(",",":"))) for t in entries))
    finally:
        db.close()


def announce():
    try:
        top=json.loads((VIEW/"head.json").read_bytes())["height"]
        file=STATE/"rounds"/str(top+1)/"candidate.tx"
        if not file.is_file():
            return
        now=time.time()
        started=file.stat().st_mtime
        if now-started>7:
            # A service restart can separate proposal creation from live voting.
            # Only an actual validator start for this round can revive a stale hint.
            markers=(file.parent/f"started-{i}" for i in range(profile(top+1)[0]))
            started=max((m.stat().st_mtime for m in markers if m.is_file()),default=started)
        if not 0<=now-started<=7:
            return
        with file.open("rb") as f:
            data=f.read(200)
        kind=None
        if data.startswith((b"ARQ_QWEN_PAY_1ARQQ1",b"ARQ_QWEN_STEP_2")):
            if data.startswith(b"ARQ_QWEN_STEP_2") and data[87:88]==bytes([6]):
                return
            kind="qwen"
        elif (data[114:115]==b"\x03" and data[115:147].hex()=="1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35"
              and data[167:].startswith(b"ARQ_GPT2_RUN_V1")):
            kind="gpt2"
        if kind and announce.last!=(top+1,started):
            put(VIEW/"pending-ai.json",json.dumps(dict(height=top+1,kind=kind,expires=started+7)).encode())
            announce.last=(top+1,started)
    except (OSError,KeyError,ValueError):
        pass


announce.last=None


def refresh():
    source = STATE/"val-0/db/snapshot"
    stamp = source.stat()
    token = (stamp.st_ino,stamp.st_mtime_ns,stamp.st_size)
    if refresh.last is not None:
        # Publish only height and workload class, never a pending transaction or prompt.
        announce()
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
            if row.get("batch_version")==2:
                index_large(VIEW,row["transactions"])
                summary={key:value for key,value in row.items() if key!="transactions"}
                put(VIEW/"blocks"/f"{height}.summary",json.dumps(summary).encode())
            else:
                for entry in row.get("transactions", []):
                    put(VIEW/"tx"/(entry["tx"]+".json"), json.dumps(entry).encode())
            if row.get("model_archive"):
                weight=row["model_archive"]
                out=VIEW/"inference"
                out.mkdir(exist_ok=True)
                part=dict(weight,height=height,body_id=row["body_id"],root=row["root"])
                key=weight["name"]
                encoded=json.dumps(part).encode()
                put(out/f"{key}-part-{weight['part']}.json",encoded)
                put(out/f"{key}-latest.json",encoded)
            if row.get("qwen_execution"):
                info_q=row["qwen_execution"]
                out=VIEW/"inference"
                out.mkdir(exist_ok=True)
                step=dict(info_q,height=height,body_id=row["body_id"],root=row["root"])
                if info_q["kind"]=="archive":
                    prefix="v2-" if info_q.get("revision")==2 else ""
                    put(out/f"{prefix}part-{info_q['part']}.json",json.dumps(step).encode())
                else:
                    put(out/(info_q["request"]+'-'+str(info_q['cursor'])+'.json'),json.dumps(step).encode())
                put(out/"latest.json",json.dumps(step).encode())
            if row.get("evm"):
                tid=row["evm"]["transactionHash"].removeprefix("0x")
                if len(tid)!=64 or bytes.fromhex(tid).hex()!=tid: raise ValueError("invalid transaction hash")
                put(VIEW/"evm"/(tid+".json"),body)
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
    for subdir in ("blocks","tx","archives","evm","qwen"): (VIEW/subdir).mkdir(parents=True,exist_ok=True)
    while True:
        try: refresh()
        except FileNotFoundError: pass  # Commit may precede publication of the receipt.
        time.sleep(.4)
