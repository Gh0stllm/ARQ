"""Produce a private Linux test bundle. Never put it in a public repository."""
from pathlib import Path
import os, sys, hashlib, runpy, subprocess, tarfile

base=Path(__file__).resolve().parent
def build(d, *, package_fn=None):
    target='x86_64-unknown-linux-musl'
    env={**os.environ,'CARGO_TARGET_DIR':str(d/'target'),
         'ARQ_EVM_TRIAL_SHA3':hashlib.sha3_256((d/'funding.json').read_bytes()).hexdigest(),
         'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld',
         'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS':'-C target-cpu=x86-64-v3'}
    env.pop('ARQ_EVM_PEAK_TRIAL',None)
    if '--peak' in sys.argv:
        env['ARQ_EVM_PEAK_TRIAL']='1'
    subprocess.run(['cargo','build','--offline','--locked','--release','--target',target,
                    '-p','arq-local-validator','-p','arq-node','--features','arq-local-validator/evm-trial','--bins'],
                    check=True,cwd=d,env=env)
    (package_fn or package)(d)

def package(d):
    release=d/'target/x86_64-unknown-linux-musl/release'
    with tarfile.open(d/'evm.tgz','w:gz') as a:
        for name in ['arq-local-validator','arq-node']:
            a.add(release/name,name)
        for name in ['rpc.py','trial.py']:
            a.add(base/name,name)
        for name in ['funding.json','cases.json','load.json']+[f'batch{i}.json' for i in range(10,17)]:
            a.add(d/name,name)
        for name in ['genesis','public','activation','fixture.json']+[f'{prefix}{i}' for prefix in ['val-','cat'] for i in range(4)]:
            a.add(d/'net'/name,'net/'+name)
if __name__=='__main__':
    os.umask(0o077)
    d=Path(sys.argv[1]).resolve()
    d.mkdir(mode=0o700)
    runpy.run_path(str(base.parent/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    subprocess.run(['node',base/'fixtures.mjs',d,*sys.argv[2:]],cwd=base,check=True)
    build(d)
