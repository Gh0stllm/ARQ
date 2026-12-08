"""Store one untrusted proof by digest, then send its small reference to consensus."""
import argparse
import hashlib
import os
import tempfile
from pathlib import Path
from fleet import STATE, submit, sync

def stage(source, fast_fields=b""):
    with source.open("rb") as file:
        data = file.read(32 * 1024 * 1024 + 1)
    if not 0 < len(data) <= 32 * 1024 * 1024:
        raise ValueError("Bridge proof exceeds the pilot limit")
    digest = hashlib.sha3_256(data).digest()
    directory = STATE / "bridge-proofs"
    directory.mkdir(exist_ok=True)
    sync(STATE)
    saved = directory / (digest.hex() + ".json")
    with tempfile.NamedTemporaryFile(dir=directory) as tmp:
        tmp.write(data)
        tmp.flush()
        os.fchmod(tmp.fileno(), 0o444)
        os.fsync(tmp.fileno())
        try:
            os.link(tmp.name, saved)
        except FileExistsError:
            with saved.open("rb") as file:
                if file.read(len(data)+1) != data:
                    raise ValueError("Conflicting stored bridge proof")
        sync(directory)
    with tempfile.NamedTemporaryFile(dir=STATE) as body:
        body.write(b"ARQ_GH0ST_DEPOSIT_V1" + fast_fields + digest)
        body.flush()
        submit(Path(body.name))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("proof",type=Path)
    parser.add_argument("--fast",nargs=2,metavar=("RECEIVER","UNITS"))
    args=parser.parse_args()
    fields=b""
    if args.fast:
        receiver=bytes.fromhex(args.fast[0])
        if len(receiver)!=32: raise ValueError("invalid ARQ recipient")
        fields=b"\x02"+receiver+int(args.fast[1]).to_bytes(16,"little")
    stage(args.proof,fields)
