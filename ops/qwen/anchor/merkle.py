"""Qwen receipt commitments for a disposable ledger. No prompts in calldata."""
import hashlib
import json
from pathlib import Path
import sys

TAG = b'ARQQ1'
DOMAIN = b'ARQ_QWEN_ANCHOR_V1'
LIMIT = 10000


def digest(kind, *items):
    return hashlib.sha3_256(DOMAIN + kind + b''.join(items)).digest()


def number(n):
    return n.to_bytes(4, 'little')


def tree(roots):
    n = len(roots)
    if not 1 <= n <= LIMIT or len(set(roots)) != n or any(len(r) != 32 for r in roots):
        raise ValueError('invalid receipt list')
    levels = [[digest(b'L', number(i), r) for i, r in enumerate(roots)]]
    while len(levels[-1]) > 1:
        row = levels[-1]
        levels.append([digest(b'N', row[i], row[min(i+1,len(row)-1)]) for i in range(0,len(row),2)])
    payload = TAG + number(n) + digest(b'R', number(n), levels[-1][0])
    return payload, levels


def path(levels, index):
    if not 0 <= index < len(levels[0]):
        raise IndexError(index)
    result = []
    for row in levels[:-1]:
        result.append(row[min(index ^ 1, len(row)-1)])
        index //= 2
    return result


def verify(payload, root, index, siblings):
    if len(payload) != 41 or not payload.startswith(TAG) or len(root) != 32:
        return False
    count = payload[5:9]
    n = int.from_bytes(count, 'little')
    if not 0 <= index < n <= LIMIT or len(siblings) != (n-1).bit_length():
        return False
    h = digest(b'L', number(index), root)
    for other in siblings:
        if len(other) != 32 or (index ^ 1) >= n and other != h:
            return False
        h = digest(b'N', other, h) if index % 2 else digest(b'N', h, other)
        index //= 2
        n = (n+1)//2
    return digest(b'R', count, h) == payload[9:]


def inputs():
    base = Path(__file__).resolve().parent.parent
    return [bytes.fromhex(json.loads(line)['root']) for folder in ('evidence','evidence2')
            for line in (base/folder/'receipts.jsonl').read_text().splitlines()]


def batch(i, receipts):
    if i == 0:
        return receipts
    return [digest(b'T', number(i), number(j)) for j in range(LIMIT)]


def prepare(d):
    receipts = inputs()
    if len(receipts) != 28:
        raise ValueError('expected 28 verified certificates')
    anchors = ['0x'+tree(batch(i, receipts))[0].hex() for i in range(7)]
    (d/'roots.json').write_text(json.dumps([r.hex() for r in receipts]))
    (d/'anchors.json').write_text(json.dumps(anchors))


if __name__ == '__main__':
    prepare(Path(sys.argv[1]))
