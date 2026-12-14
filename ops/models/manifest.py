"""Form the binary model tree. Verify image provenance before returning any path."""
import hashlib
import json
from pathlib import Path
import struct

WIDTH = 1 << 20
LEAF = b'ARQ_MODEL_PART_V1'
NODE = b'ARQ_MODEL_NODE_V1'


def digest(*parts):
    h = hashlib.sha3_256()
    for part in parts:
        h.update(part)
    return h.digest()


def tree(file, expected, size):
    if file.stat().st_size != size or file.is_symlink():
        raise ValueError('invalid image')
    layer = []
    image = hashlib.sha256()
    with file.open('rb') as f:
        while part := f.read(WIDTH):
            image.update(part)
            layer.append(digest(LEAF, bytes.fromhex(expected), struct.pack('<I',len(layer)), part))
    if image.hexdigest() != expected or not layer:
        raise ValueError('digest mismatch')
    levels = [layer]
    while len(layer)>1:
        layer = [digest(NODE,layer[i],layer[min(i+1,len(layer)-1)]) for i in range(0,len(layer),2)]
        levels.append(layer)
    return levels


def proof(levels, index):
    if not 0 <= index < len(levels[0]):
        raise ValueError('bad chunk number')
    path = bytearray()
    for layer in levels[:-1]:
        path.extend(layer[min(index^1,len(layer)-1)])
        index //= 2
    return bytes(path)


if __name__ == '__main__':
    for name, size, sha in [
        ('gemma',2489894016,'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19'),
        ('phi',2491874272,'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a')]:
        file = Path('/opt/arq-models-v1')/(name+'.gguf')
        levels=tree(file,sha,size)
        print(json.dumps(dict(name=name,size=size,sha256=sha,width=WIDTH,parts=len(levels[0]),
                              root=levels[-1][0].hex(),first=levels[0][0].hex(),proof=proof(levels,0).hex())))
