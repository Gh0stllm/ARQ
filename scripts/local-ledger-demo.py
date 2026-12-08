"""Exercise the release binaries using disposable keys and a fresh local database."""
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def run(name, *args):
    return subprocess.check_output(
        [ROOT / "target/release" / name, *map(str, args)], text=True
    ).strip()


def demo(folder):
    db = folder / "ledger"
    original, rotated, beneficiary = [folder / f"{name}.arqkey" for name in ("old", "new", "recipient")]
    sender = run("arq-wallet", "keygen", "ml", original)
    run("arq-wallet", "keygen", "both", rotated)
    recipient = run("arq-wallet", "keygen", "ml", beneficiary)
    chain = run("arq-node", "init", db, "01" * 32, sender, 1_000_000)

    def submit(key, address, nonce, version, action, *fields):
        tx = folder / f"{address}-{nonce}.tx"
        run("arq-wallet", "sign", key, chain, address, nonce, version, 100, 70_000, 1,
            tx, action, *fields)
        receipt = run("arq-node", "submit", db, tx)
        assert "success=true" in receipt, receipt
        print(f"{action}: {tx.stat().st_size} bytes, {receipt}")
        return tx

    submit(original, sender, 0, 0, "register")
    transfer = submit(original, sender, 1, 0, "transfer", recipient, 150_000)
    assert transfer.stat().st_size == 3473
    submit(beneficiary, recipient, 0, 0, "register")
    submit(original, sender, 2, 0, "rotate", rotated)
    submit(rotated, sender, 3, 1, "transfer", recipient, 100)
    before = run("arq-node", "status", db)
    replay = subprocess.run([ROOT / "target/release/arq-node", "submit", db, transfer],
                            capture_output=True, text=True)
    assert replay.returncode and "stale nonce" in replay.stderr
    assert before == run("arq-node", "status", db)
    print(before)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="arq-local-") as tmp:
        demo(Path(tmp))
