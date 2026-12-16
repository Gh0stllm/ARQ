"""Lossless ARQ forest benchmark for local successor snapshots."""
import argparse
import hashlib
import json
from pathlib import Path
import time
import ahp
import forest
from window2 import digest_range


def run(view,path):
    prior=json.loads((Path(__file__).parent/'window-95515-105114.json').read_text())
    t=time.monotonic()
    with path.open('xb') as out:
        stats=forest.pack(view,95515,105114,out)
    compressed=time.monotonic()
    with path.open('rb') as f:
        audit=digest_range(forest.read(f))
    ahp.check(audit==prior['audit']==prior['native']['audit'])
    ahp.check(stats['raw']==prior['ahp1']['raw_bytes'] and stats['votes']==prior['native']['paired_votes'])
    ahp.check(stats['bytes']==path.stat().st_size and stats['compared']==stats['published_checksums']==9600)
    restored=time.monotonic()
    sha=hashlib.sha512()
    with path.open('rb') as f:
        for b in iter(lambda:f.read(1<<20),b''):
            sha.update(b)
    print(json.dumps(dict(stats,first=95515,last=105114,audit=audit,sha512=sha.hexdigest(),
         pack_and_compare_s=round(compressed-t,3),disk_decode_and_digest_s=round(restored-compressed,3),
         bytes_saved_vs_2h=prior['ahp2h']['size']-stats['bytes']),indent=2))


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('archive',type=Path)
    p.add_argument('--view',type=Path)
    p.add_argument('--restore',type=Path)
    args=p.parse_args()
    if args.restore:
        with args.archive.open('rb') as stream:
            print(digest_range(forest.read(stream),args.restore))
    elif args.view:
        run(args.view,args.archive)
    else:
        p.error('supply --view to pack or --restore to unpack')
