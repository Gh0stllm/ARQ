"""Run seven local testnet heights, including one offline validator and certified catch-up."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile

BIN = Path(__file__).resolve().parents[1] / "target/release"


def run(name, *args):
    return subprocess.check_output([BIN / name, *map(str, args)], text=True).strip()


def network(root):
    public = root / "public"
    public.mkdir()
    for i in range(4):
        node = root / f"val-{i}"
        node.mkdir()
        for role in ("peer", "vote"):
            key = node / f"{role}.arqkey"
            run("arq-wallet", "keygen", "ml", key)
            run("arq-wallet", "export-policy", key, public / f"{role}-{i}")

    roster = b"".join(p.read_bytes() for p in sorted(public.iterdir()))
    network_id = hashlib.sha3_256(b"ARQ_FOUR_LOCAL_V1" + roster).hexdigest()
    old, new, recipient = [root / f"{n}.arqkey" for n in ("old", "new", "recipient")]
    sender = run("arq-wallet", "keygen", "ml", old)
    run("arq-wallet", "keygen", "both", new)
    receiver = run("arq-wallet", "keygen", "ml", recipient)
    stores = [root / f"val-{i}" / "db" for i in range(4)]
    chains = {run("arq-node", "init", db, network_id, sender, 1_000_000) for db in stores}
    assert len(chains) == 1
    chain = chains.pop()
    if run("arq-node", "init", root / "genesis", network_id, sender, 1_000_000) != chain:
        raise RuntimeError("Genesis archive chain ID mismatch")

    def height(number, key, who, nonce, version, *action):
        bus = root / f"h{number}"
        bus.mkdir()
        online = [0, 1, 3] if number == 6 else list(range(4))
        (bus / "participants").write_text(" ".join(map(str, online)))
        run("arq-wallet", "sign", key, chain, who, nonce, version, 100, 70_000, 1,
            bus / "candidate.tx", *action)
        workers = []
        try:
            for i in online:
                workers.append(subprocess.Popen([BIN / "arq-local-validator", root, str(i), bus],
                                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True))
            decisions = set()
            for process in workers:
                output, error = process.communicate(timeout=30)
                if process.returncode:
                    raise RuntimeError(error)
                decisions.add(output.strip())
            if len(decisions) != 1:
                raise RuntimeError(f"Validator decisions differ: {decisions}")
            decision = decisions.pop()
            assert f"height={number} " in decision and f"votes={len(online)}" in decision
            print(decision, flush=True)
        finally:
            for process in workers:
                if process.poll() is None:
                    process.kill()
                process.wait()
        if number == 6:
            source = root / "val-0/blocks/6"
            damaged = bytearray(source.read_bytes())
            damaged[-1] ^= 1
            (bus / "damaged.commit").write_bytes(damaged)
            before = run("arq-node", "status", stores[2])
            trial = subprocess.run([BIN / "arq-local-validator", "replay", root, "2", bus / "damaged.commit"],
                                   capture_output=True)
            assert trial.returncode and before == run("arq-node", "status", stores[2])
            print(run("arq-local-validator", "replay", root, 2, source), flush=True)
        assert len({run("arq-node", "status", db) for db in stores}) == 1

    height(1, old, sender, 0, 0, "register")
    height(2, old, sender, 1, 0, "transfer", receiver, 150_000)
    height(3, recipient, receiver, 0, 0, "register")
    height(4, old, sender, 2, 0, "rotate", new)
    height(5, new, sender, 3, 1, "transfer", receiver, 100)
    counter = BIN.parent / "wasm32-unknown-unknown/release/arq_counter.wasm"
    salt = bytes(32)
    contract = hashlib.sha3_256(b"ARQ_CONTRACT_V1" + bytes.fromhex(sender) +
                                (4).to_bytes(8, "little") + salt +
                                hashlib.sha3_256(counter.read_bytes()).digest()).hexdigest()
    height(6, new, sender, 4, 1, "deploy", counter, salt.hex(), "")
    height(7, new, sender, 5, 1, "call", contract, 7, "01")
    for db in stores:
        assert run("arq-node", "slot", db, contract, salt.hex()) == "01" + "00" * 31
        assert "balance=7 " in run("arq-node", "account", db, contract)
    balances = {run("arq-node", "account", db, receiver) for db in stores}
    assert len(balances) == 1 and "balance=142122 " in balances.pop()
    print("All four reopened databases agree on the balances and the WASM counter slot.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--validators", type=int, choices=[4], default=4)
    parser.add_argument("--state-dir", type=Path,
                        help="Create a new private directory and retain its keys, blocks and databases.")
    args = parser.parse_args()
    if args.state_dir is None:
        with tempfile.TemporaryDirectory(prefix="arq-net-", dir="/tmp") as temp:
            network(Path(temp))
    else:
        root = args.state_dir.absolute()
        root.mkdir(mode=0o700)
        network(root)
