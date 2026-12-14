"""Supervise one persistent local validator or admit a signed transaction."""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

STATE = Path(os.environ.get("ARQ_STATE", "/var/lib/arq-chain"))
BIN = Path(os.environ.get("ARQ_BIN", "/opt/arq-chain/bin"))
ROUNDS = STATE / "rounds"


def run(tool, *args):
    r = subprocess.run([BIN / tool, *map(str, args)], capture_output=True, text=True, timeout=55)
    if r.returncode:
        raise RuntimeError(f"{tool}: {r.stderr.strip()}")
    return r.stdout.strip()


def fields(line):
    return dict(item.split("=", 1) for item in line.split() if "=" in item)


def db(i):
    return STATE / f"val-{i}" / "db"


def status(i):
    # The deployed v1 status command takes an exclusive database lock, which
    # races the validator opening its store. Read the atomically renamed file
    # through a private snapshot so polling cannot interrupt a consensus round.
    with tempfile.TemporaryDirectory() as tmp:
        shutil.copyfile(db(i) / "snapshot", Path(tmp) / "snapshot")
        return fields(run("arq-node", "status", tmp))


def sync(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def lock(path, wait=False):
    with path.open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX if wait else fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def seat(i):
    with lock(STATE / f"val-{i}" / "service.lock"):
        height = int(status(i)["height"])
        print(f"seat {i} ready at height {height}", flush=True)
        while True:
            h = height + 1
            rd = ROUNDS / str(h)
            if not rd.is_dir():
                time.sleep(.2)
                continue
            attempt = rd / f"started-{i}"
            try:
                if attempt.exists():
                    # Any seat's archive is usable only after the Rust verifier
                    # checks the candidate, both quorums and the local parent.
                    archives = (STATE / f"val-{seat}" / "blocks" / str(h)
                                for seat in (i, *(s for s in range(4) if s != i)))
                    cert = next((path for path in archives if path.is_file()), None)
                    if cert:
                        run("arq-local-validator", "replay-round", STATE, i, cert, rd)
                    else:
                        run("arq-local-validator", "resume", STATE, i, rd)
                    print(f"seat {i} recovered height {h}", flush=True)
                else:
                    attempt.touch(exist_ok=False)
                    sync(rd)
                    print(run("arq-local-validator", STATE, i, rd), flush=True)
            except (RuntimeError, subprocess.TimeoutExpired) as error:
                # Another seat can still be auditing or finishing this height.
                # Re-read the committed snapshot if the child died after publication.
                print(f"seat {i} awaiting verified recovery at {h}: {error}", flush=True)
                if int(status(i)["height"]) == height:
                    time.sleep(2)
                    continue
            expected = json.loads((rd / "receipt.json").read_text())
            current = status(i)
            if current["root"] != expected["root"] or int(current["height"]) != h:
                raise RuntimeError(f"seat {i} disagrees with admitted transaction at {h}")
            height = h


def submit(path):
    with path.open("rb") as f:
        data = f.read(60001)
    if not 0 < len(data) <= 60000:
        raise ValueError("Envelope must fit in a single consensus record")
    if data.startswith(b"ARQ_EMPTY_BLOCK_V1"):
        raise ValueError("Empty proposals require validator consensus scheduling")
    tx = hashlib.sha3_256(data).hexdigest()
    with lock(STATE / "submit.lock", wait=True):
        propose(data, tx)


# A root-owned marker is changed only while holding submit.lock. Leave
# already finalized credits, pending returns, payouts and ordinary traffic live.
BRIDGE_PAUSE = Path("/etc/arq-bridge.pause")
RETURN_GATEWAY = "0x41525101000000000000000000000000000000fc"

def check_bridge(data, receipt, draining=False):
    try:
        BRIDGE_PAUSE.lstat()
    except FileNotFoundError:
        return
    except OSError:
        pass
    if data.startswith(b"ARQ_EVM_LIVE_V1"):
        # Use the executed destination for raw, protected and typed calls.
        try:
            to=json.loads(bytes.fromhex(receipt["output"]))["to"]
            if to is None or isinstance(to,str) and to.lower()!=RETURN_GATEWAY:
                return
        except (ValueError, TypeError, KeyError, UnicodeError):
            pass
        raise ValueError("Bridge maintenance")
    if data[:2]==b"\x01\x00" and len(data)>114 and data[114] in (8,10) and not draining:
        raise ValueError("Bridge maintenance")

def propose(data=None, tx=None, qwen=None, prepared=None, *, draining=False):
    # New rounds are private directories. The validator account must own them.
    if os.geteuid() != ROUNDS.stat().st_uid:
        raise PermissionError("Proposals must run as the validator service account")
    index = STATE / "receipts" / tx if tx else None
    if index and index.is_file():
        cached = json.loads(index.read_text())
        if cached["tx"] != tx:
            raise ValueError("Receipt index damaged")
        print(json.dumps(cached))
        return
    # Recover a committed or in-flight submission after an operator process restart.
    recent = int(status(0)["height"])
    if (ROUNDS / str(recent+1)).is_dir():
        recent += 1
    rd = ROUNDS / str(recent)
    previous = json.loads((rd / "receipt.json").read_text()) if recent else None
    if previous and not (STATE / "receipts" / previous["tx"]).exists():
        complete(rd, previous)
    if previous and previous["tx"] == tx:
        print(json.dumps(previous))
        return
    tips = [status(i) for i in range(4)]
    if any(t != tips[0] for t in tips) or int(tips[0]["height"]) != recent:
        raise RuntimeError("Replica tips or archived heights disagree")
    if data is None:
        if previous and time.time() - (rd/"receipt.json").stat().st_mtime < 4.95:
            return
        receipt = fields(run("arq-local-validator", "preview-empty", db(0)))
        data = bytes.fromhex(receipt.pop("body"))
        tx = hashlib.sha3_256(data).hexdigest()
    elif prepared is not None:
        if (not data.startswith(b"ARQ_QWEN_STEP_2") or data[55:87].hex()!=tips[0]["root"]
            or hashlib.sha3_256(data).hexdigest()!=tx):
            raise RuntimeError("stale prepared proposal")
        receipt = dict(prepared)
    elif data.startswith((b"ARQ_QWEN_PAY_1",b"ARQ_TRANSFER_BATCH_V1",b"ARQ_TRANSFER_BATCH_V2",b"ARQ_EVM_LIVE_V1",b"ARQ_GPT2_BATCH_V1")):
        with tempfile.NamedTemporaryFile(dir=STATE) as candidate:
            candidate.write(data)
            candidate.flush()
            receipt = fields(run("arq-local-validator", "preview-batch", db(0), candidate.name))
    elif data.startswith(b"ARQ_GH0ST_DEPOSIT_V1"):
        with tempfile.NamedTemporaryFile(dir=STATE) as candidate:
            candidate.write(data)
            candidate.flush()
            receipt = fields(run("arq-local-validator","preview-deposit",STATE,candidate.name))
    else:
        with tempfile.TemporaryDirectory(dir=STATE) as tmp:
            work = Path(tmp)
            (work / "db").mkdir()
            shutil.copyfile(db(0) / "snapshot", work / "db/snapshot")
            (work / "candidate.tx").write_bytes(data)
            receipt = fields(run("arq-node", "submit", work / "db", work / "candidate.tx"))
    if receipt["tx"] != tx or receipt["success"] != "true" or int(receipt["height"]) != recent + 1:
        raise ValueError("Preflight rejected transaction")
    # Pace accepted proposals inside the same submission lock. Reject invalid
    # traffic before waiting, so a bad signature cannot consume a slot.
    if previous and data is not None:
        age = time.time() - (rd/"receipt.json").stat().st_mtime
        pace = 5.0 if (STATE/"q20-enabled").exists() else 4.95
        if age < pace:
            time.sleep(min(pace, pace-age))
    check_bridge(data,receipt,draining)
    receipt["chain"] = tips[0]["chain"]
    tmp = Path(tempfile.mkdtemp(prefix=".prepare-", dir=ROUNDS))
    for name, value in [("candidate.tx", data), ("participants", b"0 1 2 3\n"),
                        ("receipt.json", json.dumps(receipt).encode())]:
        (tmp / name).write_bytes(value)
        sync(tmp / name)
    if qwen:
        (tmp/"qwen.json").write_text(json.dumps(qwen))
        sync(tmp/"qwen.json")
    sync(tmp)
    rd = ROUNDS / str(recent + 1)
    tmp.rename(rd)
    sync(ROUNDS)
    complete(rd, receipt)
    print(json.dumps(receipt))


def complete(rd, receipt):
    until = time.monotonic() + 70
    while time.monotonic() < until:
        try:
            tips = [status(i) for i in range(4)]
        except RuntimeError as e:
            if "busy" not in str(e):
                raise
        else:
            if all(t["height"] == receipt["height"] and t["root"] == receipt["root"]
                   and t["chain"] == receipt["chain"] for t in tips):
                index = STATE / "receipts" / receipt["tx"]
                if not index.exists():
                    os.link(rd / "receipt.json", index)
                    sync(index.parent)
                # All four snapshots now include the height and its archives.
                # The transient signed messages are redundant after this point.
                for message in rd.glob("resume-*"):
                    message.unlink(missing_ok=True)
                return
        time.sleep(.25)
    raise RuntimeError("Transaction remains pending; inspect the four services before retrying")


def propose_payments(body, height):
    """Call under submit.lock with a signed V1 payment batch and the next height."""
    if not body.startswith(b"ARQ_TRANSFER_BATCH_V1") or height != int(status(0)["height"]) + 1:
        raise ValueError("expected a V1 payment batch for the next block")
    if (STATE/"q20-enabled").exists():
        import q20_producer
        candidate = q20_producer.choose(bytes(body), status(0))
        if candidate:
            data, preview = candidate
            propose(data, preview["tx"], prepared=preview)
            try:
                q20_producer.warm()
            except (OSError,ValueError,RuntimeError,KeyError,subprocess.SubprocessError):
                print("Deferring Qwen precomputation",flush=True)
            return preview["tx"]
    qwen = []
    if (STATE/"qwen-enabled").exists():
        try:
            import qwen_live
            body, qwen = qwen_live.select(STATE, height, bytes(body))
        except (ImportError, OSError, ValueError):
            print("Skipping unavailable AI queue", flush=True)
    digest = hashlib.sha3_256(body).hexdigest()
    propose(body, digest, qwen)
    if qwen:
        try:
            qwen_live.acknowledge(STATE, ROUNDS / str(height))
        except (OSError, ValueError):
            print("AI queue acknowledgement deferred", flush=True)
    return digest


def produce_return():
    # Read the quorum-committed authorization under submit.lock, including after restart.
    view = json.loads(run("arq-local-validator", "live-view", db(0)))
    pending = view.get("pendingReturn")
    if not pending:
        return False
    data = bytes.fromhex(pending)
    if len(data) != 3481:
        raise ValueError("invalid return size")
    propose(data, hashlib.sha3_256(data).hexdigest(),draining=True)
    return True


def produce_idle():
    # One in-flight round. Skip missed ticks after downtime rather than making a backlog.
    if (STATE/"qwen-enabled").exists():
        # A committed round survives an idle service restart.
        try:
            import qwen_live
            with lock(STATE/"submit.lock",wait=True):
                last = int(status(0)["height"])
                for h in range(max(1,last-16),last+1):
                    folder = ROUNDS/str(h)
                    if (folder/"qwen.json").exists():
                        tx = json.loads((folder/"receipt.json").read_bytes())["tx"]
                        if (STATE/"receipts"/tx).is_file():
                            qwen_live.acknowledge(STATE,folder)
        except (OSError,ImportError,ValueError,RuntimeError):
            print("Deferred AI queue recovery",flush=True)
    units = [f"arq-validator@{i}.service" for i in range(4)]
    while True:
        start = time.monotonic()
        ready = subprocess.run(["systemctl", "show", "--property=ActiveState","--value", *units],
                               capture_output=True,text=True,timeout=3)
        if ready.stdout.split() == ["active"]*4 and shutil.disk_usage(STATE).free > 10*1024**3:
            try:
                with lock(STATE/"submit.lock"):
                    if not produce_return():
                        propose()
            except BlockingIOError:
                pass
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                print(f"block deferred: {error}", flush=True)
        time.sleep(max(.25, 5 - (time.monotonic()-start)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    cmd = parser.add_subparsers(dest="mode", required=True)
    cmd.add_parser("seat").add_argument("seat", type=int, choices=range(4))
    cmd.add_parser("submit").add_argument("file", type=Path)
    cmd.add_parser("status")
    cmd.add_parser("idle")
    args = parser.parse_args()
    if args.mode == "seat":
        seat(args.seat)
    elif args.mode == "idle":
        produce_idle()
    elif args.mode == "submit":
        submit(args.file)
    else:
        print(json.dumps([status(i) for i in range(4)], indent=2))
