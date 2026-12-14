"""Continuously verify eligibility at the latest four-seat checkpoint, without keys.
Each process independently executes and checks a rolling copy. There is no voting API.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
CACHE=Path(os.environ.get('ARQ_PUBLIC_CACHE','/var/lib/arq-verify/val-0/blocks'))
MAX=36_000_041+4*(3312+34622)
GEN=Path('genesis')
VAL=HERE/'arq-local-validator'


def require(value):
    if not value:
        raise RuntimeError('invalid preflight state')


def atomic(path,data):
    tmp=path.with_suffix('.writing')
    with tmp.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)
    fd=os.open(path.parent,os.O_DIRECTORY|os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def record(h):
    path=CACHE/f'{h}.zst'
    if not path.exists():
        return None
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=MAX+100000)
    with subprocess.Popen(['zstd','-q','-M64MB','-d','-c',path],stdout=subprocess.PIPE) as proc:
        data=proc.stdout.read(MAX+1)
        if len(data)>MAX:
            proc.kill()
        require(proc.wait(timeout=5)==0)
    require(41<=len(data)<=MAX and data[:19]==b'ARQ_LOCAL_COMMIT_V2'
            and int.from_bytes(data[19:27],'little')==h)
    size=int.from_bytes(data[35:39],'little')
    require(0<size<=36_000_000 and 39+size<len(data))
    return data,data[39:39+size]


def command(*args):
    out=subprocess.check_output(args,timeout=65,text=True)
    return dict(x.split('=',1) for x in out.strip().split() if '=' in x)


def link(path,target):
    if not path.is_symlink():
        path.symlink_to(target)
    require(path.resolve(strict=True)==target.resolve(strict=True))


def run(seat,limit=0):
    require(seat in range(4,12) and Path.cwd()!=HERE)
    home=Path(f'val-{seat}')
    local=str(seat%4)
    require(not (home/'signer').exists() and not (home/'vote.arqkey').exists())
    db=home/'db'
    for d in (db,home/'blocks',GEN/'parent',GEN/'checkpoint'):
        d.mkdir(parents=True,exist_ok=True)
    link(Path('public'),HERE/'public')
    link(Path('val-'+local),home)
    for name in ('voting.bin','category.bin'):
        link(GEN/name,HERE/name)
    anchor=json.loads((HERE/'anchor.json').read_text())
    start=(HERE/'snapshot').read_bytes()
    require(hashlib.sha256(start).hexdigest()==anchor['sha256'])
    state=db/'snapshot'
    if not state.exists():
        require(not Path('started').exists())
        atomic(state,start)
    tip=command(HERE/'arq-node','status',db)
    height=int(tip['height'])
    require(tip['chain']==CHAIN and height>=anchor['height'])
    if height==anchor['height']:
        require(tip['root']==anchor['root'])
    else:
        require(Path('started').exists())
    atomic(Path('started'),b'preflight v1')
    n=0
    while not limit or n<limit:
        h=height+1
        next_block=record(h)
        if next_block is None:
            if (CACHE/f'{h+10}.zst').exists():
                raise RuntimeError('missing history, refresh from a verified checkpoint')
            time.sleep(.4)
            continue
        began=time.monotonic()
        cert,body=next_block
        atomic(GEN/'parent/snapshot',state.read_bytes())
        atomic(GEN/'last.bin',cert)
        atomic(GEN/'candidate.tx',body)
        expected=command(VAL,'check-candidate','.',db,str(seat),str(h),tip['root'],GEN/'candidate.tx')
        require(expected['tx']==hashlib.sha3_256(body).hexdigest() and expected['parent']==tip['root'])
        command(VAL,'replay-round','.',local,GEN/'last.bin',GEN)
        tip=command(HERE/'arq-node','status',db)
        require(tip['chain']==CHAIN and int(tip['height'])==h and tip['root']==expected['root'])
        atomic(GEN/'checkpoint/snapshot',state.read_bytes())
        check=command(VAL,'check-transition','.',str(seat),str(h),tip['root'])
        require(check==dict(seat=str(seat),checkpoint=str(h),root=tip['root'],sealed='false',activated='false'))
        row=dict(height=h,seat=seat,root=tip['root'],voting=False,ms=round(1000*(time.monotonic()-began)))
        atomic(Path('checked.json'),json.dumps(row).encode())
        print(json.dumps(row),flush=True)
        (home/'blocks'/str(h-2)).unlink(missing_ok=True)
        height=h
        n+=1


if __name__=='__main__':
    os.umask(0o077)
    with open('preflight.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        run(int(sys.argv[1]))
