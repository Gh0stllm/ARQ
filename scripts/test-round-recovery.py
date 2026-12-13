"""Restart four disposable validators at real signing boundaries, then audit all stores."""
import importlib.util
import os
import struct
from pathlib import Path
import subprocess
import tempfile
import time

module = importlib.util.spec_from_file_location("fleet_fixture", Path(__file__).with_name("four-validators.py"))
fixture = importlib.util.module_from_spec(module)
module.loader.exec_module(fixture)
binary = fixture.BIN / "arq-local-validator"


def start(root, bus, seats, resume):
    return [subprocess.Popen([binary, *(["resume"] if resume else []), root, str(i), bus],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE) for i in seats]


def finish(workers):
    try:
        for worker in workers:
            output, error = worker.communicate(timeout=25)
            assert worker.returncode == 0, (output, error)
    finally:
        stop(workers)


def stop(workers):
    for worker in workers:
        if worker.poll() is None:
            worker.kill()
        worker.wait()


def statuses(root):
    return [fixture.run("arq-node", "status", root / f"val-{i}/db") for i in range(4)]


def test(root):
    fixture.network(root)
    sender = fixture.run("arq-wallet", "address", root / "old.arqkey")
    receiver = fixture.run("arq-wallet", "address", root / "recipient.arqkey")
    state = dict(item.split("=") for item in statuses(root)[0].split())
    chain = state["chain"]
    account = dict(item.split("=") for item in fixture.run("arq-node", "account", root/"val-0/db", sender).split())
    nonce = int(account["nonce"])
    for offset, interrupt in enumerate(("prevote", "proposal", "legacy", "mixed", "peer-replay")):
        height = 8 + offset
        bus = root / f"r{height}"
        bus.mkdir()
        (bus / "participants").write_text("0 1 2 3")
        def candidate(path, amount):
            path.unlink(missing_ok=True)
            fixture.run("arq-wallet", "sign", root/"new.arqkey", chain, sender, nonce+offset,
                        account["version"], 100, 70000, 1, path, "transfer", receiver, amount)
        tx = bus / "candidate.tx"
        candidate(tx, 1)
        before = statuses(root)
        leader = height % 4
        if interrupt in ("prevote", "proposal"):
            # Withhold a peer so the recovering seat cannot finalize. Kill it
            # after observing its signed vote, then restart all four.
            workers = start(root, bus, [leader], True)
            try:
                deadline = time.monotonic() + 6
                while not (bus / f"resume-{leader}-prevote").exists():
                    if workers[0].poll() is not None:
                        raise RuntimeError(workers[0].stderr.read().decode())
                    assert time.monotonic() < deadline, "prevote never reached disk"
                    time.sleep(.005)
            finally:
                stop(workers)
            original = tx.read_bytes()
            candidate(tx, 2)
            bad = subprocess.run([binary, "resume", root, str(leader), bus], capture_output=True)
            assert bad.returncode and b"conflicts with recorded vote" in bad.stderr
            assert before == statuses(root)
            tx.write_bytes(original)
            if interrupt == "proposal":
                (bus / f"resume-{leader}-proposal").unlink()
        elif interrupt == "legacy":
            # A FIFO without a reader holds each real worker immediately after
            # its journal fsync and before it can publish a precommit signature.
            pipes = [bus / f"resume-{i}-precommit.next" for i in range(4)]
            for pipe in pipes:
                os.mkfifo(pipe)
            workers = start(root, bus, range(4), False)
            try:
                deadline = time.monotonic() + 10
                while True:
                    records = [(root/f"val-{i}/signer/decision").read_bytes() for i in range(4)]
                    header_size = len(b"ARQ_SIGNER_V1") + 64
                    if all(struct.unpack_from("<QQB", data, header_size) == (height, 0, 2)
                           for data in records):
                        break
                    assert time.monotonic() < deadline, "workers did not reach precommit"
                    time.sleep(.01)
            finally:
                stop(workers)
            assert before == statuses(root)
            assert all(not (root/f"val-{i}/blocks/{height}").exists() for i in range(4))
            # The old release had no message files, only its decision journals.
            for message in bus.glob("resume-*"):
                message.unlink()
            original = tx.read_bytes()
            candidate(tx, 3)
            bad = subprocess.run([binary, "resume", root, str(leader), bus], capture_output=True)
            assert bad.returncode and b"conflicts with recorded vote" in bad.stderr
            tx.write_bytes(original)
        elif interrupt == "mixed":
            # Leave the leader at prevote while all three peers durably
            # precommit. The leader must authenticate the old prevote quorum.
            workers = start(root, bus, [leader], True)
            write_gate = root/f"val-{leader}/signer/decision.next"
            others = [i for i in range(4) if i != leader]
            try:
                deadline = time.monotonic() + 10
                while not (bus/f"resume-{leader}-prevote").exists():
                    assert time.monotonic() < deadline
                    time.sleep(.01)
                os.mkfifo(write_gate)
                workers.extend(start(root, bus, others, True))
                while not all((bus/f"resume-{i}-precommit").exists() for i in others):
                    assert time.monotonic() < deadline
                    time.sleep(.01)
            finally:
                stop(workers)
                write_gate.unlink(missing_ok=True)
            assert statuses(root) == before
        else:
            saved = (root/"val-2/db/snapshot").read_bytes()
            finish(start(root, bus, range(4), False))
            (root/"val-2/db/snapshot").write_bytes(saved)
            (root/f"val-2/blocks/{height}").unlink()
            good = root/f"val-0/blocks/{height}"
            bad = bytearray(good.read_bytes())
            bad[-1] ^= 1
            (bus/"bad").write_bytes(bad)
            trial = subprocess.run([binary, "replay-round", root, "2", bus/"bad", bus], capture_output=True)
            assert trial.returncode and statuses(root)[2] == before[2]
            subprocess.run([binary, "replay-round", root, "2", good, bus], check=True)
        if interrupt != "peer-replay":
            finish(start(root, bus, range(4), True))
        tips = statuses(root)
        assert len(set(tips)) == 1 and f"height={height} " in tips[0]
        archives = {(root/f"val-{i}/blocks/{height}").read_bytes() for i in range(4)}
        assert len(archives) == 1
        for i in range(4):
            subprocess.run([binary, "audit-seat", root, str(i)], check=True, stdout=subprocess.DEVNULL)
        print(f"{interrupt}: four audited replicas finalized height {height}", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="arq-resume-", dir="/tmp") as directory:
        test(Path(directory))
