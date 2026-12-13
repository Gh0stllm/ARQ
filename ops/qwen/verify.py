"""Verify a recorded staging run against a fixed roster, session and terminal receipt."""
import argparse
import json
from pathlib import Path
import layer


def audit(folder, count, expected, tool, limit, model=layer.ORIGINAL):
    layer.TOOL = tool.resolve()
    session = (folder / "session.txt").read_text().strip()
    if len(bytes.fromhex(session)) != 32 or count < 1:
        raise ValueError("session or count")
    receipts = [json.loads(line) for line in (folder / "receipts.jsonl").read_bytes().splitlines()]
    if len(receipts) != count:
        raise ValueError("incomplete transcript")
    parent = "00" * 32
    for index, receipt in enumerate(receipts):
        if receipt["index"] != index:
            raise ValueError("invalid sequence")
        req = layer.request(session, index, parent, receipt["question"], limit)
        req["model_sha256"] = model
        cert = (folder / f"{index}.cert").read_bytes()
        parent = layer.check(folder / "public", req, receipt["result"], cert)
        if parent != receipt["root"]:
            raise ValueError("altered certificate")
    if parent != expected:
        raise ValueError("unexpected final commitment")
    print(f"Verified {count} questions and {count * 8} signatures. Final commitment {parent}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("count", type=int)
    parser.add_argument("root", help="terminal commitment recorded independently")
    parser.add_argument("--tool", type=Path, default=Path("target/release/examples/ai-certificate"))
    parser.add_argument("--limit", type=int, choices=(64, 128), default=128)
    parser.add_argument("--tuned", action="store_true", help="verify a fine-tuned staging transcript")
    args = parser.parse_args()
    audit(args.folder, args.count, args.root, args.tool, args.limit, layer.MODEL if args.tuned else layer.ORIGINAL)


if __name__ == "__main__":
    main()
