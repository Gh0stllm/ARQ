"""Prepare the read-only replay assets. No inference code or weights are required."""
import hashlib
import shutil
import sys
from pathlib import Path

def prepare(tokenizer):
    here = Path(__file__).resolve().parent
    data = tokenizer.read_bytes()
    if hashlib.sha256(data).hexdigest() != '8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6':
        raise ValueError("Unexpected GPT-2 tokenizer")
    first = here.parents[2] / 'contracts/gpt2-archive/verified-output.json'
    shutil.copyfile(first, here / 'first.json')
    (here / 'tokenizer.json').write_bytes(data)

if __name__ == '__main__':
    prepare(Path(sys.argv[1]))
