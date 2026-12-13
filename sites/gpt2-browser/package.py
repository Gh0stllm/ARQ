"""Bundle a verified ARQ weight image for the explorer CDN, one shard per weight block."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
output = here.parent / "explorer/ai"
output.mkdir(exist_ok=True)
archive = here.parents[1] / "contracts/gpt2-archive"
data = Path(sys.argv[1]).read_bytes()
tokenizer = Path(sys.argv[2]).read_bytes()
model = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1"
if len(data) != 127716426 or hashlib.sha3_256(data).hexdigest() != model:
    raise ValueError("Model image does not match the on-chain archive")
if hashlib.sha256(tokenizer).hexdigest() != "8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6":
    raise ValueError("Wrong GPT-2 tokenizer")
subprocess.run(["cargo", "build", "--locked", "--release", "--target", "wasm32-unknown-unknown"],
               cwd=here, check=True)
shutil.copyfile(here / "target/wasm32-unknown-unknown/release/arq_gpt2_browser.wasm", output / "engine.wasm")
shutil.copyfile(archive / "verified-output.json", output / "first.json")
shutil.copyfile(archive / "blocks.json", output / "archive.json")
(output / "tokenizer.json").write_bytes(tokenizer)
shards = output / model
shards.mkdir(exist_ok=True)
offset = 0
for block in json.loads((archive / "blocks.json").read_text())[1:]:
    size = 55000 if offset == 0 else 96 * 55000
    part = data[offset:offset + size]
    (shards / f"{block['height']}.bin").write_bytes(part)
    offset += len(part)
if offset != len(data):
    raise ValueError("Incomplete block list")
