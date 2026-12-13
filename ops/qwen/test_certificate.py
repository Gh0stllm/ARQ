"""Run against built staging tools. Never reads existing keys."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def test_tools(tool, keygen):
    def invoke(args, data, ok=True):
        r = subprocess.run([tool, *args], input=data, capture_output=True, timeout=20)
        if (r.returncode == 0) != ok or r.returncode not in (0, 1):
            raise RuntimeError((r.returncode, r.stderr[:150]))
        return r.stdout

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        claim = hashlib.sha3_512(b"test").digest()
        votes = []
        for i in range(4):
            seat = root / str(i)
            subprocess.run([keygen, "keygen", seat], check=True)
            shutil.copyfile(seat / "key.pub", root / f"{i}.pub")
        for i in range(4):
            args = ["vote", root, root / str(i), str(i)]
            votes.append(invoke(args, claim))
            invoke(args, claim[:32] + bytes(32), False)
        args = ["check", root]
        cert = claim + b"".join(votes)
        invoke(args, cert)
        for offset in (0, 32, 64, 64 + 4627, len(cert) - 1):
            bad = bytearray(cert)
            bad[offset] ^= 1
            invoke(args, bad, False)
        invoke(args, cert[:-1], False)
        invoke(args, cert + b"x", False)
        invoke(args, claim + votes[0] * 4, False)
        invoke(args, claim + b"".join(votes[::-1]), False)
        shutil.copyfile(root / "0.pub", root / "1.pub")
        invoke(args, cert, False)
    print("PASS valid certificate and 14 rejection cases")


if __name__ == "__main__":
    test_tools(*sys.argv[1:])
