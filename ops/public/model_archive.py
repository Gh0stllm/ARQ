"""ARQ op 6. The archive preserves exact GGUF bytes alongside ordinary payments."""
import hashlib
import struct

FIRST = 80520
CHAIN = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
TAG = b'ARQ_QWEN_STEP_2'
WIDTH = 1 << 20
IMAGES = (
    ('gemma', 2489894016, '04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19',
     '1623eb23427bc0b4aafc1d228b469a427c21e9e3e7da6ba9a849a118019a4021'),
    ('phi', 2491874272, '88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a',
     '04dd5187de24844c393636d9db553ab771462d86ddd6501191aed8cccb242e1f'),
)


def bounds(raw, start=0):
    if (len(raw) < start+91 or not raw.startswith(TAG+bytes.fromhex(CHAIN), start)
        or raw[start+87] != 6 or raw[start+88] >= len(IMAGES)
        or struct.unpack_from('<Q', raw, start+47)[0] < FIRST):
        raise ValueError('invalid archive header')
    model, index = struct.unpack_from('<BH', raw, start+88)
    size = IMAGES[model][1]
    if index*WIDTH >= size:
        raise ValueError('part out of range')
    return model, index, min(WIDTH, size-index*WIDTH)


def decode(raw, height):
    model, index, length = bounds(raw)
    name, size, sha, root = IMAGES[model]
    parts = (size+WIDTH-1)//WIDTH
    pos = 91+length
    end = pos+32*(parts-1).bit_length()
    if (struct.unpack_from('<Q', raw, 47)[0] != height or len(raw) < end+4
        or len(raw) > WIDTH+61000 or not raw.startswith(b'ARQ_TRANSFER_BATCH_V1', end+4)
        or not 0 < len(raw)-end-4 == struct.unpack_from('<I', raw, end)[0] <= 60000):
        raise ValueError('wrong height or payment framing')
    data = memoryview(raw)[91:pos]
    leaf = hashlib.sha3_256(b'ARQ_MODEL_PART_V1'+bytes.fromhex(sha)+struct.pack('<I', index))
    leaf.update(data)
    node, at, count = leaf.digest(), index, parts
    while count > 1:
        sibling = raw[pos:pos+32]
        if (at^1) >= count and sibling != node:
            raise ValueError('noncanonical tail')
        pair = sibling+node if at & 1 else node+sibling
        node = hashlib.sha3_256(b'ARQ_MODEL_NODE_V1'+pair).digest()
        pos += 32
        at, count = at//2, (count+1)//2
    if node.hex() != root:
        raise ValueError('invalid weight proof')
    return raw[end+4:], dict(name=name, model=sha, kind='weights', parent=raw[55:87].hex(),
                             part=index, parts=parts, size=length, total_bytes=size,
                             merkle_root=root, sha256=hashlib.sha256(data).hexdigest())
