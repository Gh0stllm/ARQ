"""Lossless transport dictionary. Only the expanded bytes ever enter consensus."""
import hashlib
from pathlib import Path

CACHE = Path('/opt/arq-models-v1')
PREFIX = {'body': 0, 'accepted': 0, 'offer': 36, 'archive': 39}


def span(kind, raw):
    from model_archive import bounds, IMAGES, WIDTH
    off = PREFIX[kind]
    if kind == 'archive' and not raw.startswith(b'ARQ_LOCAL_COMMIT_V2'):
        raise ValueError('bad archive framing')
    model, part, size = bounds(raw, off)
    path = CACHE/(IMAGES[model][0]+'.gguf')
    if path.is_symlink() or path.stat().st_size != IMAGES[model][1]:
        raise ValueError('dictionary unavailable')
    with path.open('rb') as image:
        image.seek(part*WIDTH)
        data = image.read(size)
    if len(data) != size:
        raise ValueError('incomplete dictionary')
    return off+91, data


def encode(kind, raw):
    off = PREFIX.get(kind)
    if off is None or raw[off+87:off+88] != b'\x06' or not raw.startswith(b'ARQ_QWEN_STEP_2',off):
        return None
    try:
        start, data = span(kind, raw)
    except (OSError, ValueError, ImportError):
        return None
    if len(data) <= 32 or not raw.startswith(data, start):
        return None
    return raw[:start]+hashlib.sha256(raw).digest()+raw[start+len(data):]


def expand(kind, wire, size):
    if kind not in PREFIX:
        raise ValueError('invalid dictionary use')
    start, data = span(kind, wire)
    if len(wire) < start+32 or len(wire)+len(data)-32 != size:
        raise ValueError('invalid dictionary size')
    raw = wire[:start]+data+wire[start+32:]
    if hashlib.sha256(raw).digest() != wire[start:start+32]:
        raise ValueError('dictionary checksum mismatch')
    return raw
