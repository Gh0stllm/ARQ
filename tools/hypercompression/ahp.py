"""ARQ history packer. Python 3.9+, libzstd. Never calls a node."""
import argparse, ctypes as c, ctypes.util, hashlib, io, json, os, resource, struct, time
from pathlib import Path
from collections import Counter

try:
    Z = c.CDLL(ctypes.util.find_library('zstd') or 'libzstd.so.1')
    for name in ['compress', 'decompress', 'compressBound']:
        getattr(Z, 'ZSTD_'+name).restype = c.c_size_t
except OSError:
    import zstandard as pyz
    Z = None
MAGIC = b'ARQ-AHP1'
HEADER = struct.Struct('<8sQQ')
FRAME = struct.Struct('<IIII32s')
U = struct.Struct('<I')
LIMIT = 48 << 20
VOTE = 34622
TAIL = 4800
PREFIX = VOTE - TAIL
MAX_DICT = 650000


def check(ok, msg='malformed archive'):
    if not ok:
        raise ValueError(msg)


def zstd(data, level=3, size=None):
    if Z is None:
        if size is None:
            return pyz.ZstdCompressor(level=level).compress(data)
        try:
            check(0 < size <= LIMIT and pyz.frame_content_size(data)==size)
            return pyz.ZstdDecompressor().decompress(data, max_output_size=size, allow_extra_data=False)
        except pyz.ZstdError as e:
            raise ValueError('zstd failure') from e
    cap = Z.ZSTD_compressBound(len(data)) if size is None else size
    check(0 < cap <= 2*LIMIT)
    buf = c.create_string_buffer(cap)
    n = (Z.ZSTD_compress(buf, cap, data, len(data), level) if size is None
         else Z.ZSTD_decompress(buf, cap, data, len(data)))
    check(n <= cap and (size is None or n == size), 'zstd failure')
    return buf.raw[:n] if n != cap else buf.raw


def take(f, n):
    check(0 <= n <= LIMIT)
    a = f.read(n)
    check(len(a) == n, 'short read')
    return a


def layout(a, h):
    check(a[:19] in (b'ARQ_LOCAL_COMMIT_V1', b'ARQ_LOCAL_COMMIT_V2'))
    height, _, body = struct.unpack_from('<QQI', a, 19)
    check(height == h and 0 < body <= 36000000, f'header {h}')
    p = 39 + body
    if a[18] == 49:
        return len(a), 0, body
    p += 1 + 3312*a[p]
    n = a[p]
    check(1 <= n <= 12 and p+1+n*VOTE == len(a), f'layout {h}')
    return p+1, n, body


def source(view, early, h, stats):
    info = json.loads((view/'blocks'/f'{h}.json').read_bytes())
    check(info['height'] == h)
    digest = info.get('archive_sha256')
    path = view/'archives'/f'{h}.commit' if digest else early/str(h)
    check(digest or h <= 154, f'missing published checksum {h}')
    with path.open('rb') as f:
        a = f.read(37000001)
    check(0 < len(a) <= 37000000)
    if digest:
        check(hashlib.sha256(a).hexdigest() == digest, f'checksum {h}')
        stats['published_checksums'] += 1
    return a


def groups(view, early, start, end, stats, guard):
    batch, total = [], 0
    for h in range(start, end+1):
        if guard and (h-start) % 128 == 0:
            guardrails(view)
        a = source(view, early, h, stats)
        if batch and (len(batch) >= 64 or total + len(a) > 12 << 20):
            yield batch
            batch, total = [], 0
        batch.append((h, a))
        total += len(a)
    if batch:
        yield batch


def guardrails(view):
    for _ in range(60):
        mem = int(Path('/proc/meminfo').read_text().split('MemAvailable:')[1].split()[0])
        pressure = float(Path('/proc/pressure/io').read_text().split('avg10=')[1].split()[0])
        if (time.time() - (view/'head.json').stat().st_mtime < 22 and
                mem > 8*1024**2 and pressure < 5 and os.getloadavg()[0] < os.cpu_count()*.7):
            return
        time.sleep(2)
    raise RuntimeError('archive benchmark yielded to host')


def encode(batch, table, stats):
    meta, opaque = io.BytesIO(), io.BytesIO()
    digest = hashlib.sha256()
    for h, a in batch:
        p, count, body = layout(a, h)
        digest.update(U.pack(len(a)))
        digest.update(a)
        stats['body_bytes'] += body
        stats['votes'] += count
        stats['raw_bytes'] += len(a)
        meta.write(U.pack(p) + bytes([count]))
        meta.write(a[:p])
        for i in range(count):
            v = memoryview(a)[p+i*VOTE:p+(i+1)*VOTE]
            meta.write(v[:203])
            opaque.write(v[203:PREFIX])
            # The final two 75 x 32-byte hypertree layers repeat across votes.
            for off in (PREFIX, PREFIX+2400):
                part = bytes(v[off:off+2400])
                idx = table.get(part)
                if idx is None:
                    if len(table) < MAX_DICT:
                        table[part] = len(table)+1
                    opaque.write(part)
                    idx = 0
                else:
                    stats['references'] += 1
                meta.write(U.pack(idx))
    m = meta.getvalue()
    packed = zstd(m, 7 if len(m) < 3000000 else 3)
    payload = opaque.getvalue()
    return FRAME.pack(len(batch), len(m), len(packed), len(payload), digest.digest()) + packed + payload


def decode(f, table, start, remaining):
    count, size, clen, plen, sha = FRAME.unpack(take(f, FRAME.size))
    check(1 <= count <= min(64, remaining) and size+plen <= LIMIT)
    m = io.BytesIO(zstd(take(f, clen), size=size))
    data = io.BytesIO(take(f, plen))
    result = []
    digest = hashlib.sha256()
    budget = LIMIT
    for h in range(start, start+count):
        p, n = struct.unpack('<IB', take(m, 5))
        budget -= p+n*VOTE
        check(n <= 12 and budget >= 0)
        a = io.BytesIO()
        a.write(take(m, p))
        for _ in range(n):
            a.write(take(m, 203))
            a.write(take(data, PREFIX-203))
            for _ in range(2):
                idx, = U.unpack(take(m, 4))
                check(idx <= len(table))
                if idx:
                    part = table[idx-1]
                else:
                    part = take(data, 2400)
                    if len(table) < MAX_DICT:
                        table.append(part)
                a.write(part)
        raw = a.getvalue()
        check(layout(raw, h)[:2] == (p, n))
        digest.update(U.pack(len(raw)))
        digest.update(raw)
        result.append((h, raw))
    check(not m.read(1) and not data.read(1) and digest.digest() == sha, 'frame integrity')
    return result


def restore(path, dest):
    with path.open('rb') as f:
        magic, h, end = HEADER.unpack(take(f, HEADER.size))
        check(magic == MAGIC and 1 <= h <= end)
        dest.mkdir(mode=0o700)
        table = []
        while h <= end:
            for height, raw in decode(f, table, h, end-h+1):
                with (dest/f'{height}.commit').open('xb') as out:
                    out.write(raw)
                h += 1
        check(not f.read(1), 'trailing data')


def run(view, early, start, end, output=None, guard=False):
    t = time.monotonic()
    stats = Counter()
    enc, dec = {}, []
    check(1 <= start <= end)
    header = HEADER.pack(MAGIC, start, end)
    commitment = hashlib.sha512(header)
    stats['packed_bytes'] = len(header)
    if output:
        output.write(header)
    last = 0
    for batch in groups(view, early, start, end, stats, guard):
        frame = encode(batch, enc, stats)
        restored = decode(io.BytesIO(frame), dec, batch[0][0], len(batch))
        check(restored == batch, 'byte comparison failed')
        stats['verified_blocks'] += len(batch)
        stats['packed_bytes'] += len(frame)
        stats['zstd1_bytes'] += len(zstd(b''.join(a for _, a in batch), 1))
        commitment.update(frame)
        if output:
            output.write(frame)
        if time.monotonic()-last >= 20:
            last = time.monotonic()
            print(batch[-1][0], round(last-t, 2), stats['packed_bytes'], flush=True)
    check(stats['verified_blocks'] == end-start+1)
    print(json.dumps(dict(stats, first=start, last=end, sha512=commitment.hexdigest(),
          seconds=round(time.monotonic()-t, 3), peak_rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
          zstd_version=Z.ZSTD_versionNumber() if Z else pyz.ZSTD_VERSION)), flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('source', type=Path)
    p.add_argument('--early', type=Path)
    p.add_argument('--restore', type=Path)
    p.add_argument('--start', type=int, default=1)
    p.add_argument('--end', type=int)
    p.add_argument('--guard', action='store_true')
    p.add_argument('--save', type=Path)
    args = p.parse_args()
    if args.restore:
        restore(args.source, args.restore)
    else:
        end = args.end or json.loads((args.source/'head.json').read_bytes())['height']
        if args.save:
            with args.save.open('xb') as out:
                run(args.source, args.early, args.start, end, out, args.guard)
        else:
            run(args.source, args.early, args.start, end, guard=args.guard)
