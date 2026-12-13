"""Check a single public chat export locally using the ARQ certificate tool."""
import argparse
from base64 import b64decode
import json
from pathlib import Path
import tempfile
import layer


def verify(record, tool):
    layer.TOOL = tool.resolve()
    req = record["request"]
    if (req["model_sha256"] not in (layer.MODEL, layer.ORIGINAL) or req["runtime_sha256"] != layer.RUNTIME
            or req["parameters"] != layer.PARAMS or len(record["keys"]) != 4):
        raise ValueError("Unexpected model, runtime or committee")
    if "anchor" in req and (req["anchor"] != record["anchor"] or
                            record["requestHash"] != layer.digest(b"ARQ_QWEN_REQUEST_V1", req).hex()):
        raise ValueError("Block reference or request hash mismatch")
    with tempfile.TemporaryDirectory() as tmp:
        for i, key in enumerate(record["keys"]):
            (Path(tmp) / f"{i}.pub").write_bytes(b64decode(key, validate=True))
        root = layer.check(Path(tmp), req, record["result"], b64decode(record["certificate"], validate=True))
        if root != record["root"]:
            raise ValueError("Certificate commitment mismatch")
    return root


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--tool", type=Path, default=Path("target/release/examples/ai-certificate"))
    args = parser.parse_args()
    print("Eight signatures verified against the included keys.", verify(json.loads(args.file.read_bytes()), args.tool))
