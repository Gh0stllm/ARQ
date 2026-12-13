"""Reproduce the fixed chunk manifest without copying the model into Git."""
from pathlib import Path
from hashlib import sha256, sha3_256
import sys

WIDTH=32*1024*1024
SIZE=1107409472
MODEL='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
RUNTIME='9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b'
def manifest(path):
    if path.stat().st_size!=SIZE:
        raise ValueError('wrong Qwen image size')
    digest=sha256()
    with path.open('rb') as f:
        while chunk:=f.read(WIDTH):
            digest.update(chunk)
            yield sha3_256(chunk).hexdigest()
    if digest.hexdigest()!=MODEL:
        raise ValueError('wrong model')
if __name__=='__main__':
    print('\n'.join(list(manifest(Path(sys.argv[1])))))
