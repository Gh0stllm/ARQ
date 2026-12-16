"""Check proofs in fresh processes against pinned statements and receipt digests."""
from pathlib import Path
import hashlib, json, sys, subprocess, tempfile
exe, folder = map(Path, sys.argv[1:])
results = json.loads(Path(__file__).with_name('results.json').read_text())
for row in results['paths']:
    i = row['index']
    receipt = folder / f'path{i}.stark'
    statement = folder / f'statement-{i}.bin'
    if hashlib.sha256(receipt.read_bytes()).hexdigest() != row['sha256']:
        raise ValueError(receipt.name)
    subprocess.run([exe.resolve(), 'verify', receipt, statement], check=True)
with tempfile.TemporaryDirectory() as tmp:
    def reject(r,s):
        result = subprocess.run([exe.resolve(),'verify',r,s],capture_output=True)
        if result.returncode != 101:
            raise ValueError(('unexpected exit',result.returncode))
    reject(receipt,folder/'statement-0.bin')
    b = bytearray(receipt.read_bytes())
    changed = Path(tmp)/'mutated'
    changed.write_bytes(b+b'!')
    reject(changed,statement)
    b[-1] ^= 1
    changed.write_bytes(b)
    reject(changed,statement)
    changed.write_bytes(statement.read_bytes()[:-1])
    reject(receipt,changed)
print('8 verified, wrong vote, trailing byte, flipped proof bit and truncated statement rejected')
