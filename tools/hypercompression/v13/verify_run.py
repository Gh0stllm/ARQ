"""Reverify an ordered prefix of exported receipts with a separate trusted client."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from benchmark import JOBS


def run(binary, original, returned):
    data = (returned/'jobs.jsonl').read_bytes()
    if not data.endswith(b'\n'):
        raise ValueError('incomplete transfer')
    rows = [json.loads(line) for line in data.splitlines()]
    if not 1 <= len(rows) <= len(JOBS):
        raise ValueError('invalid job count')
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for f in ['index.bin','checked.rows']:
            shutil.copyfile(original/f, work/f)
        env = dict(os.environ)
        if 'RISC0_DEV_MODE' in env:
            raise ValueError('dev mode forbidden')
        def verify(args, succeeds):
            p = subprocess.run([binary, *map(str,args)],capture_output=True,env=env,timeout=60)
            if succeeds:
                if p.returncode or not p.stdout.endswith(f'verified {args[-2]}-{args[-1]}\n'.encode()):
                    raise RuntimeError('verification failed',p.stderr[:250])
            elif p.returncode!=101:
                raise ValueError('expected verifier rejection',args,p.returncode)
        for row, expected in zip(rows, JOBS):
            label, first, last, mode = expected
            if tuple(row[k] for k in ['label','first','last','mode']) != expected:
                raise ValueError('wrong range or order')
            f = work/f'v13-{first}-{last}.stark'
            raw = (returned/label/f.name).read_bytes()
            if not 0 < len(raw) < 5000000 or len(raw)!=row['receipt_bytes']:
                raise ValueError('size')
            if hashlib.sha256(raw).hexdigest()!=row['sha256']:
                raise ValueError('digest')
            args=['verify',work,first,last]
            f.write_bytes(raw)
            verify(args, True)
            verify(['verify-root',f], False)
            f.write_bytes(raw+b'!')
            verify(args, False)
            changed=bytearray(raw)
            changed[len(raw)//2]^=1
            f.write_bytes(changed)
            verify(args, False)
            f.write_bytes(raw)
            print('checked',label,first,last,mode,len(raw),flush=True)
        print(len(rows),'verified, full-history receipt absent')


if __name__=='__main__':
    run(*(Path(p).resolve(strict=True) for p in sys.argv[1:]))
