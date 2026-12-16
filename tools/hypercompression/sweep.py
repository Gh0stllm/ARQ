"""Compare metadata compression levels and raw Zstd on fixed windows.
Writes no files. The AHP1 decoder accepts every level without changes."""
from collections import Counter
from pathlib import Path
import argparse
import io
import json

import ahp


def sweep(view, first, count):
    stats, enc = Counter(), {}
    levels = (1, 3, 7, 12, 19)
    dec = []
    for batch in ahp.groups(view, None, first, first+count-1, stats, True):
        frame = ahp.encode(batch, enc, stats)
        header = frame[:ahp.FRAME.size]
        n, size, clen, plen, sha = ahp.FRAME.unpack(header)
        meta = ahp.zstd(frame[len(header):len(header)+clen], size=size)
        payload = frame[len(header)+clen:]
        stats['default'] += len(frame)
        raw = b''.join(a for _, a in batch)
        for level in (1, 9):
            comp = ahp.zstd(raw, level)
            ahp.check(ahp.zstd(comp, size=len(raw)) == raw)
            stats[f'raw_zstd_{level}'] += len(comp)
        best = frame
        for level in levels:
            ahp.guardrails(view)
            comp = ahp.zstd(meta, level)
            candidate = ahp.FRAME.pack(n, size, len(comp), plen, sha)+comp+payload
            stats[f'meta_zstd_{level}'] += len(candidate)
            if len(candidate) < len(best):
                best = candidate
        restored = ahp.decode(io.BytesIO(best), dec, batch[0][0], n)
        ahp.check(restored == batch)
        stats['best'] += len(best)
    for name in ['best', 'default'] + [f'meta_zstd_{i}' for i in levels]:
        stats[name] += ahp.HEADER.size
    print(json.dumps(dict(stats, first=first, count=count)), flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('view', type=Path)
    p.add_argument('first', type=int)
    p.add_argument('count', type=int)
    args = p.parse_args()
    sweep(args.view, args.first, args.count)
