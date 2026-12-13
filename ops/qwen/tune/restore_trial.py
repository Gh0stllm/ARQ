"""Rebuild the trial image inside the disposable unit. Never write to the base."""
import hashlib
from pathlib import Path
import json
import shutil

from manifest import MODEL, SIZE


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def restore(base):
    spec = json.loads(Path('delta.json').read_bytes())
    if digest(base) != spec['base'] or spec['model'] != MODEL or spec['base'] == MODEL:
        raise ValueError('unexpected base or target')
    out = Path('model.gguf')
    with base.open('rb') as source, out.open('xb') as dest, Path('delta').open('rb') as patch:
        shutil.copyfileobj(source, dest)
        end = 0
        for offset, length in sorted(spec['changed']):
            if not (end <= offset < offset + length <= SIZE and length < 16*1024*1024):
                raise ValueError('bad patch range')
            end = offset + length
            source.seek(offset)
            dest.seek(offset)
            xor = patch.read(length)
            if len(xor) != length:
                raise ValueError('missing data')
            value = int.from_bytes(source.read(length), 'little') ^ int.from_bytes(xor, 'little')
            dest.write(value.to_bytes(length, 'little'))
        if patch.read(1):
            raise ValueError('trailing data')
    if digest(out) != MODEL:
        raise ValueError('wrong trial digest')
