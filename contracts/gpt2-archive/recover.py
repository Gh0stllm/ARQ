"""Download signed mainnet blocks and reconstruct the pinned model on a clean machine."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
ROSTER = ROOT / "bin/arq-local-validator/src/mainnet/category5-roster.bin"
BASE = "https://explorer.arq.fyi/v1/blocks/"
LIMIT = 6300000


def fetch(height):
    for retry in range(4):
        try:
            url = f"{BASE}{height}/finality/certificate.bin"
            with urllib.request.urlopen(url, timeout=45) as stream:
                data = stream.read(LIMIT + 1)
            if not data.startswith(b"ARQ_LOCAL_COMMIT_V2") or len(data) > LIMIT:
                raise ValueError("Invalid certificate")
            return data
        except OSError:
            if retry == 3:
                raise
            time.sleep(2 ** retry)


def recover(destination):
    index = json.loads(Path(__file__).with_name("blocks.json").read_text())
    if destination.exists():
        raise FileExistsError(destination)
    if len(index) != 27:
        raise ValueError("Expected 27 model blocks")
    subprocess.run(["cargo", "build", "--locked", "--release", "-p", "arq-cat5",
                    "--example", "gpt2-archive"], cwd=ROOT, check=True)
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for item in index:
            height = int(item["height"])
            data = fetch(height)
            if hashlib.sha256(data).hexdigest() != item["archive_sha256"]:
                raise ValueError(f"Archive checksum mismatch at {height}")
            file = Path(tmp) / str(height)
            file.write_bytes(data)
            files.append(file)
        subprocess.run([ROOT / "target/release/examples/gpt2-archive",
                        ROSTER, destination, *files], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    recover(parser.parse_args().destination)
