"""Build a self-contained explorer from a retained private staging run."""
import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile

PROJECT = Path(__file__).resolve().parents[1]
BIN = PROJECT / "target/release"


def status(db):
    raw = subprocess.check_output([BIN / "arq-node", "status", db], text=True)
    return dict(field.split("=", 1) for field in raw.split())


def export(state, out):
    tips = [status(state / f"val-{i}/db") for i in range(4)]
    tip = tips[0]
    if not all(t == tip for t in tips):
        raise ValueError("Validator tips differ")
    height = int(tip["height"])
    raw = subprocess.check_output([BIN / "arq-local-validator", "inspect-archive", state, str(height)], text=True)
    head, *rows = raw.splitlines()
    chain, committee = head.split()
    blocks = []
    for row in rows:
        h, tx, sender, action, root, votes, recipient, amount, success = row.split()
        blocks.append(dict(height=int(h), tx=tx, sender=sender, action=action, root=root,
                           votes=int(votes), recipient=None if recipient=="-" else recipient,
                           amount=None if amount=="-" else amount, success=success=="true"))
    genesis = status(state / "genesis")
    replay_root = blocks[-1]["root"] if blocks else genesis["root"]
    if chain != tip["chain"] or len(blocks) != height or replay_root != tip["root"]:
        raise ValueError("Certified archive differs from the validator tip")
    data = json.dumps(dict(chain=chain, committee=committee, blocks=blocks), separators=(",", ":"))
    template = (PROJECT / "explorer/snapshot.template.html").read_text()
    if template.count("__ARQ_DATA__") != 1:
        raise ValueError("Missing explorer data slot")
    network = json.loads((PROJECT / "networks/arq.json").read_text())
    if chain == network["chain_id"]:
        template = template.replace("Private staging snapshot", "ARQ network · verified snapshot")
    html = template.replace("__ARQ_DATA__", data.replace("<", r"\u003c"))
    with NamedTemporaryFile(mode="w", dir=out.parent, delete=False) as f:
        try:
            f.write(html)
            f.flush()
            os.replace(f.name, out)
        finally:
            Path(f.name).unlink(missing_ok=True)
    print(f"Verified {height} certified blocks, final root {replay_root}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", type=Path)
    parser.add_argument("html", type=Path)
    args = parser.parse_args()
    export(args.state, args.html)
