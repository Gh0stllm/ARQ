"""Run from a short temporary path. Never publish the private fixture or bundle."""
import os,sys,subprocess,tarfile,runpy
from pathlib import Path
if not __debug__:
    raise RuntimeError('assertions required')
here=Path(__file__).resolve().parent
repo=here.parents[2]
os.umask(0o077)
def build(d,portable=False):
    if not (d/'net/fixture.json').exists():
        d.mkdir(mode=0o700,exist_ok=True)
        runpy.run_path(str(repo/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    target='x86_64-unknown-linux-musl'
    env=dict(os.environ,CARGO_TARGET_DIR=str(d/'target'),
             CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER='rust-lld',
             CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS='-C target-cpu=x86-64-v3')
    subprocess.run(['cargo','build','--release','--locked','--offline','--target',target,
                    '-p','arq-local-validator','-p','arq-wallet','-p','arq-node',
                    '--features','arq-local-validator/qwen-portable-trial' if portable else 'arq-local-validator/qwen-execution-trial'],env=env,cwd=d,check=True)
    return target

def pack(d,target):
    with tarfile.open(d/'trial.tgz','w:gz') as t:
        for name in ('arq-wallet','arq-node','arq-local-validator'):
            t.add(d/'target'/target/'release'/name,name)
        for name in ['fixture.json','public','genesis','sender.arqkey','activation']+[
                prefix+str(i) for prefix in ('val-','cat') for i in range(4)]:
            t.add(d/'net'/name,'net/'+name)
        for name in ['trial.py','manifest.py']:
            t.add(here/name,name)
        for name in ['qwen_chunks.txt','qwen_decode.py']:
            t.add(d/'crates/state/src'/name,name)
if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    if dest.exists():
        raise SystemExit('use a fresh output directory')
    pack(dest,build(dest))
