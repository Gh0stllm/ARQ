"""Run in a fresh private directory. Never publish the trial archive or keys."""
from pathlib import Path
import hashlib
import json
import os
import runpy
import subprocess
import sys
import tarfile

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent))
from build import verify_evidence, repo
from merkle import inputs

target = 'x86_64-unknown-linux-musl'


def prepare(d):
    verify_evidence()
    runpy.run_path(str(repo/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    subprocess.run(['node',repo/'evm/shared-fixtures.mjs',d],check=True)
    (d/'roots.json').write_text(json.dumps([r.hex() for r in inputs()]))
    env = dict(os.environ, CARGO_TARGET_DIR=str(d/'target'),
               ARQ_EVM_TRIAL_SHA3=hashlib.sha3_256((d/'funding.json').read_bytes()).hexdigest(),
               CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER='rust-lld',
               CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS='-C target-cpu=x86-64-v3')
    env.pop('ARQ_EVM_PEAK_TRIAL',None)
    cmd = ['cargo','build','--offline','--locked','--release','--target',target,
           '-p','arq-local-validator','--features','arq-local-validator/qwen-trial,arq-local-validator/evm-trial']
    for args in [['-p','arq-node','--bins'],['--example','batch-load']]:
        subprocess.run(cmd+args,env=env,cwd=d,check=True)


def package(d):
    with tarfile.open(d/'shared.tgz','w:gz') as out:
        for name in ['arq-local-validator','arq-node','examples/batch-load']:
            out.add(d/'target'/target/'release'/name,Path(name).name)
        for script in [here/'trial.py',here/'attach.py',here.parent/'merkle.py',repo/'evm/rpc.py']:
            out.add(script,script.name)
        for name in ['funding.json','payments.json','roots.json']:
            out.add(d/name,name)
        inputs = ['genesis','public','activation','fixture.json','sender.arqkey']
        for name in inputs+[f'{prefix}{i}' for prefix in ['val-','cat'] for i in range(4)]:
            out.add(d/'net'/name,'net/'+name)


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('assertions required')
    os.umask(0o077)
    d = Path(sys.argv[1]).resolve()
    d.mkdir(mode=0o700)
    prepare(d)
    package(d)
