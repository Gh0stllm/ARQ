"""Offline comparison of fused leaves and proof-carrying joins, with a hard job deadline."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time

# Different paths for identical ranges must verify against the same expected journal.
JOBS = [
    ("early", 1, 1, "leaf"), ("early", 2, 2, "leaf"), ("early", 1, 2, "join"),
    ("early", 3, 4, "batch"), ("early", 1, 4, "join"),
    ("early-direct", 1, 4, "batch"),
    ("paired", 100000, 100000, "leaf"), ("paired", 99999, 99999, "leaf"),
    ("paired", 99999, 100000, "join"), ("paired-direct",99999,100000,"batch"),
    ("handover",79124,79125,"batch")
]

def plan(first,last):
    if last-first+1<=8:
        yield (first,last,"batch")
    else:
        mid=(first+last)//2
        yield from plan(first,mid)
        yield from plan(mid+1,last)
        yield (first,last,"join")

def check_plan():
    pending={}
    for a,b,kind in plan(1,100000):
        if kind=="batch":
            if not 1<=b-a+1<=8: raise ValueError("bad batch")
            count=b-a+1
        else:
            m=(a+b)//2
            count=pending.pop((a,m))+pending.pop((m+1,b))
        pending[a,b]=count
    if pending!={(1,100000):100000}: raise ValueError("incomplete schedule")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('binary',type=Path)
    parser.add_argument('archive',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--stop-before',type=int,required=True)
    parser.add_argument('--execute-only',action='store_true')
    opts=parser.parse_args()
    check_plan()
    root=opts.output.resolve()
    root.mkdir(exist_ok=False)
    env=os.environ.copy()
    if 'RISC0_DEV_MODE' in env: raise ValueError('development mode forbidden')
    if not opts.execute_only:
        env['RISC0_PROVER']='local'
        gpu=subprocess.check_output(['nvidia-smi','--query-gpu=name','--format=csv,noheader'],text=True).strip()
        if 'B300' not in gpu: raise ValueError(gpu)
        print(gpu,flush=True)
    for label,first,last,kind in JOBS:
        if opts.execute_only and kind=="join": continue
        d=root/label
        if not d.exists():
            d.mkdir()
            for name in ['transition.bin','index.bin','checked.rows',*(f'{i}.commit' for i in (1,2,3,4,79124,79125,99999,100000))]:
                src=(opts.archive/name).resolve(strict=True)
                (d/name).symlink_to(src)
        def invoke(action):
            args=[str(opts.binary.resolve()),action,str(d),str(first),str(last)]
            if action!='verify' and kind=='batch': args.append('batch')
            remaining=opts.stop_before-time.time()
            if remaining<2: raise TimeoutError('stop before budget deadline')
            return subprocess.check_output(args,timeout=remaining,env=env,text=True)
        item=dict(label=label,first=first,last=last,mode=kind)
        print('starting',item,flush=True)
        if opts.execute_only:
            item['execution_cycles']=int(re.search(r'cycles (\d+)',invoke('execute'))[1])
        else:
            start=time.monotonic()
            result=invoke('prove')
            elapsed=time.monotonic()-start
            m=re.search(r'total cycles (\d+) user cycles (\d+) segments (\d+)',result)
            if not m: raise ValueError("missing cycle metrics")
            t=time.monotonic()
            if invoke('verify').strip().splitlines()[-1]!=f'verified {first}-{last}':
                raise ValueError('independent verification failed')
            verify=time.monotonic()-t
            raw=(d/f'v13-{first}-{last}.stark').read_bytes()
            if not 0<len(raw)<5000000: raise ValueError('receipt size')
            item.update(total_cycles=int(m[1]),user_cycles=int(m[2]),segments=int(m[3]),
                        prove_wall_s=elapsed,verify_wall_s=verify,receipt_bytes=len(raw),
                        sha256=hashlib.sha256(raw).hexdigest())
        with (root/'jobs.jsonl').open('a') as f: print(json.dumps(item),file=f)
        print(json.dumps(item),flush=True)
if __name__=='__main__':
    main()
