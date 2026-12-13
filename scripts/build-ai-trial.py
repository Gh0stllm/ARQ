"""Build a fresh, disposable fixture. The private output contains test keys."""
from pathlib import Path
import os,runpy,subprocess,sys,tarfile
if not __debug__:raise RuntimeError('assertions required')
scripts=Path(__file__).resolve().parent
def pack(d,fast=False):
    target='x86_64-unknown-linux-musl'
    env=dict(os.environ,CARGO_TARGET_DIR=str(d/'target'),
             CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER='rust-lld',
             CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS='-C target-cpu=x86-64-v3')
    subprocess.run(['cargo','build','--locked','--offline','--release','--target',target,
                    '-p','arq-local-validator','-p','arq-node','-p','arq-wallet',
                    '--features','arq-local-validator/ai-fast-trial' if fast else 'arq-local-validator/ai-trial'],cwd=d,env=env,check=True)
    with tarfile.open(d/'ai-trial.tgz','w:gz') as out:
        if fast:
            (d/'fast-mode').write_text('100')
            out.add(d/'fast-mode','fast-mode')
        for binary in ['arq-node','arq-local-validator','arq-wallet']:
            out.add(d/'target'/target/'release'/binary,binary)
        for item in ['public','genesis','fixture.json','activation','sender.arqkey']+[
                prefix+str(i) for prefix in ['val-','cat'] for i in range(4)]:
            out.add(d/'net'/item,'net/'+item)
        out.add(scripts/'ai-contabo.py','run.py')
        if (d/'net/sender1.arqkey').exists():
            for filename in ('ai_budget.py','ai_session.py'):
                out.add(scripts/filename,filename)
            out.add(d/'net/sender1.arqkey','net/sender1.arqkey')
if __name__=='__main__':
    os.umask(0o077)
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(mode=0o700)
    runpy.run_path(str(scripts/'stress-category5.py'))['bench'](dest,0,export=True,multi="--console" in sys.argv)
    pack(dest,'--fast' in sys.argv)
