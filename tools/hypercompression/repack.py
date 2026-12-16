"""Offline AHP1 optimization. Use only on a trusted, complete saved archive."""
import argparse
import hashlib
import io
from pathlib import Path

import ahp


def optimize(source, dest):
    with source.open('rb') as src, dest.open('xb') as out:
        header = ahp.take(src, ahp.HEADER.size)
        magic, h, end = ahp.HEADER.unpack(header)
        ahp.check(magic == ahp.MAGIC and 1 <= h <= end)
        out.write(header)
        digest = hashlib.sha512(header)
        table = []
        while h <= end:
            head = ahp.take(src, ahp.FRAME.size)
            n, size, clen, plen, sha = ahp.FRAME.unpack(head)
            ahp.check(1 <= n <= min(64, end-h+1) and size+plen <= ahp.LIMIT)
            best = ahp.take(src, clen)
            meta = ahp.zstd(best, size=size)
            payload = ahp.take(src, plen)
            for level in (1, 3, 7, 12, 19):
                candidate = ahp.zstd(meta, level)
                if len(candidate) < len(best):
                    best = candidate
            ahp.check(ahp.zstd(best, size=size) == meta)
            frame = ahp.FRAME.pack(n, size, len(best), plen, sha)+best+payload
            ahp.decode(io.BytesIO(frame), table, h, end-h+1)
            out.write(frame)
            digest.update(frame)
            h += n
        ahp.check(not src.read(1))
        print(src.tell(), out.tell(), digest.hexdigest())


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('source', type=Path)
    p.add_argument('dest', type=Path)
    args = p.parse_args()
    optimize(args.source, args.dest)
