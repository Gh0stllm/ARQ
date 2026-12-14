"""Negative tests only. Use a copied, finalized snapshot and two public exports."""
from pathlib import Path
from hashlib import sha256
import subprocess
import sys
import tempfile

def check(exe, db, exports):
    base = Path(__file__).resolve().parents[2]
    legacy = (base / "bridge/burn-verifier/src/voting-roster.bin").read_bytes()
    category = (base / "bin/arq-local-validator/src/mainnet/category5-roster.bin").read_bytes()
    for index in (1, 2):
        data = (exports / f"public-{index}.bin").read_bytes()
        if len(data) != 4 * 6562:
            raise ValueError("wrong standby export length")
        for start in range(0, len(data), 6562):
            legacy += data[start:start+1953]
            category += data[start+3906:start+6562]
    keys = legacy + category
    digest = sha256((db / "snapshot").read_bytes()).digest()
    with tempfile.TemporaryDirectory() as temp:
        bundle = Path(temp) / "handoff.bin"
        def reject(data, expected):
            bundle.write_bytes(data)
            result = subprocess.run([exe, "verify-handoff", db, bundle],
                                    capture_output=True, text=True, timeout=20)
            if result.returncode != 1 or expected not in result.stderr or result.stdout:
                raise RuntimeError(f"expected rejection for {expected}, got {result.returncode} {result.stderr}")
        reject(keys, "bad handoff length")
        reject(keys + bytes(2), "wrong quorum or framing")
        reject(keys + bytes([3,8]), "bad handoff records")
        reject(bytes([0]) + keys[1:] + bytes(2), "invalid key")
        reject(keys + bytes([3,8]) + bytes(11 * 37729), "ML-DSA verification failed")
        reject(keys + bytes([4,12]) + bytes(16 * 37729 + 1), "bad handoff length")
    if sha256((db / "snapshot").read_bytes()).digest() != digest:
        raise RuntimeError("snapshot changed")
    print("PASS: six invalid handoffs rejected, snapshot unchanged")

if __name__ == "__main__":
    check(*map(Path, sys.argv[1:]))
