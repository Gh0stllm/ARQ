"""Run explicitly named v11 proof jobs on an isolated archive copy."""
import argparse, hashlib, json, os, subprocess, time
from pathlib import Path

def main():
    p=argparse.ArgumentParser()
    p.add_argument('binary',type=Path)
    p.add_argument('directory',type=Path)
    p.add_argument('--stop-before',type=int,required=True,help='Unix UTC deadline')
    p.add_argument('jobs',nargs='+',help='Height or first-last in bottom-up order')
    opt=p.parse_args()
    d=opt.directory.resolve()
    exe=str(opt.binary.resolve())
    def run(mode,args):
        remaining=opt.stop_before-time.time()
        if remaining<5:raise TimeoutError('benchmark deadline')
        result=subprocess.run([exe,mode,str(d),*args],check=True,encoding='utf8',
            stdout=subprocess.PIPE,timeout=remaining,env=dict(os.environ,RISC0_PROVER='local'))
        return result.stdout.strip().splitlines()[-1]
    for job in opt.jobs:
        args=job.split('-')
        a,b=int(args[0]),int(args[-1])
        if not 1<=a<=b<=100000 or len(args)>2:raise ValueError(job)
        path=d/f'v11-{a}-{b}.stark'
        if path.exists():raise FileExistsError(path)
        print('start',job,int(time.time()),flush=True)
        line=run('execute',args)
        cycles=int(line.split()[1])
        start=time.monotonic()
        status=run('prove',args)
        wall=time.monotonic()-start
        print(status,flush=True)
        if not status.startswith(f'proved {a}-{b} bytes '):raise ValueError(status)
        start=time.monotonic()
        if run('verify',args)!=f'verified {a}-{b}':raise ValueError('verification')
        verify=time.monotonic()-start
        raw=path.read_bytes()
        if not 0<len(raw)<=5000000:raise ValueError('size')
        stats=dict(first=a,last=b,guest_cycles=cycles,receipt_bytes=len(raw),
            prove_and_check=status.split()[-1],wall_s=round(wall,6),
            verify_wall_s=round(verify,6),sha256=hashlib.sha256(raw).hexdigest())
        with (d/'jobs.jsonl').open('a') as f:
            f.write(json.dumps(stats)+'\n')
        print(json.dumps(stats),flush=True)
if __name__=='__main__':main()

