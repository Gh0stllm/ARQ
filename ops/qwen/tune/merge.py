"""Merge a checkpoint into an independent Q4_K_M image using GGML b13171."""
import argparse
import ctypes as c
import json
from pathlib import Path
import shutil
import numpy as np
from safetensors import safe_open
from image import tensors, sha, BASE


def merge(args):
    if sha(args.base) != BASE or args.output.exists():
        raise ValueError('use the pinned base and a fresh destination')
    gg = c.CDLL(str(args.lib))
    encode = gg.ggml_quantize_chunk
    encode.restype = c.c_size_t
    encode.argtypes = [c.c_int, c.c_void_p, c.c_void_p, c.c_int64, c.c_int64, c.c_int64, c.c_void_p]
    with safe_open(args.checkpoint, framework='numpy') as f:
        params = {k:f.get_tensor(k) for k in f.keys()}
        scale = float(f.metadata()['scale'])
    if len(params) != 96 or scale != 2.:
        raise ValueError('wrong checkpoint')
    changed = []
    with args.output.open('xb') as dest:
        with args.base.open('rb') as src:
            shutil.copyfileobj(src, dest)
        for key, w, kind, offset in tensors(args.base, args.lib):
            if key+'.a' not in params:
                continue
            a, b = params.pop(key+'.a'), params.pop(key+'.b')
            if a.shape != (w.shape[1],16) or b.shape != (16,w.shape[0]):
                raise ValueError('unexpected adapter shape')
            w += scale * (a @ b).T
            if not np.isfinite(w).all():
                raise ValueError('invalid matrix')
            nbytes = w.size//256 * {12:144,14:210}[kind]
            buf = np.empty(nbytes, dtype=np.uint8)
            n = encode(kind, w.ctypes.data, buf.ctypes.data, 0, *w.shape, None)
            if n != nbytes:
                raise ValueError('GGML block type mismatch')
            dest.seek(offset)
            dest.write(buf)
            changed.append([offset, n])
    if params or len(changed) != 48 or args.output.stat().st_size != args.base.stat().st_size:
        raise ValueError('incomplete merge')
    print(json.dumps(dict(base=BASE, checkpoint=sha(args.checkpoint), model=sha(args.output),
                          bytes=args.output.stat().st_size, changed=changed)))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    for arg in ('base','lib','checkpoint','output'):
        p.add_argument(arg, type=Path)
    merge(p.parse_args())
