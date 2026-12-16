"""Use real receipts to test the trusted verifier, including child substitution."""
from pathlib import Path
import subprocess,sys,tempfile,json,os

exe,inputs,receipts=map(lambda p:Path(p).resolve(),sys.argv[1:4])
results={}
with tempfile.TemporaryDirectory() as td:
    d=Path(td)
    for name in ['index.bin','checked.rows']:
        (d/name).symlink_to(inputs/name)
    def check(name,l,r,good=False,mode='verify',dev=False):
        env=dict(os.environ)
        if dev:env['RISC0_DEV_MODE']='1'
        p=subprocess.run([exe,mode,d,str(l),str(r)],capture_output=True,env=env,timeout=60)
        if p.returncode<0 or (p.returncode==0)!=good:
            raise RuntimeError((name,p.returncode,p.stderr[-250:]))
        results[name]='accepted' if good else 'rejected'
    def proof(a,b):
        return f'v11-{a}-{b}.stark'
    pairs=[(1,2),(99999,100000),(3,4),(1,4),(79124,79125),(5,6),(7,8),(5,8),(1,8)]
    for a,b in pairs:
        f=proof(a,b)
        if not (receipts/f).is_file():continue
        root=(receipts/f).read_bytes()
        mid=(a+b)//2
        left,right=proof(a,mid),proof(mid+1,b)
        tag=f'{a}-{b} '
        for p in d.glob('*.stark'):p.unlink()
        (d/f).write_bytes(root)
        check(tag+'root without children',a,b,True)
        check(tag+'missing children',a,b,mode='execute')
        check(tag+'developer mode',a,b,dev=True)
        for desc,bad in [('truncated',root[:-4]),('trailing',root+b'x'),('bit flip',root[:100]+bytes([root[100]^1])+root[101:]),('wrong interval',(receipts/left).read_bytes())]:
            (d/f).write_bytes(bad)
            check(tag+desc,a,b)
        (d/f).unlink()
        (d/left).write_bytes((receipts/right).read_bytes())
        (d/right).write_bytes((receipts/left).read_bytes())
        check(tag+'swapped children',a,b,mode='execute')
        (d/left).write_bytes((receipts/left).read_bytes())
        check(tag+'duplicate child',a,b,mode='execute')
        (d/right).write_bytes((receipts/right).read_bytes())
        check(tag+'correct children',a,b,True,mode='execute')
if not results:raise RuntimeError('no merged receipts')
print(json.dumps(results,indent=2))
