"""Secondary B300 test. Same v13 image and segment limit, simultaneous leaf provers."""
import concurrent.futures as cf
import hashlib, json, os, subprocess, sys, time
from pathlib import Path
binary,source,out=map(lambda p:Path(p).resolve(),sys.argv[1:4])
deadline=int(sys.argv[4])
if 'RISC0_DEV_MODE' in os.environ or deadline-time.time()<60:raise ValueError('invalid start')
out.mkdir(exist_ok=False)
for name in ('index.bin','checked.rows','99999.commit','100000.commit'):
    (out/name).symlink_to((source/name).resolve(strict=True))
def job(a,b):
    def run(mode):
        timeout=deadline-time.time()
        if timeout<1:raise TimeoutError()
        return subprocess.check_output([binary,mode,out,str(a),str(b)],timeout=timeout,
            env=dict(os.environ,RISC0_PROVER='local'),text=True)
    start=time.monotonic()
    log=run('prove')
    if run('verify').strip().splitlines()[-1]!=f'verified {a}-{b}':raise ValueError('verification')
    duration=time.monotonic()-start
    raw=(out/f'v13-{a}-{b}.stark').read_bytes()
    if not 0<len(raw)<5000000:raise ValueError('size')
    r=dict(first=a,last=b,seconds=duration,sha256=hashlib.sha256(raw).hexdigest(),
           size=len(raw),metrics=next(x for x in log.splitlines() if x.startswith('total cycles ')))
    print(json.dumps(r),flush=True)
    return r
t=time.monotonic()
with cf.ThreadPoolExecutor(max_workers=2) as pool:
    rows=list(pool.map(job,[99999,100000],[99999,100000]))
rows.append(job(99999,100000))
print(json.dumps(dict(rows=rows,wall_seconds=time.monotonic()-t)),flush=True)
