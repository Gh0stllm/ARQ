"""Build an ephemeral bundle. This archive contains private trial keys."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tarfile
import merkle

base = Path(__file__).resolve().parent
repo = base.parents[2]


def package(d):
    release = d/'target/x86_64-unknown-linux-musl/release'
    with tarfile.open(d/'anchor.tgz','w:gz') as out:
        out.add(release/'arq-local-validator','arq-local-validator')
        out.add(repo/'evm/rpc.py','rpc.py')
        for name in ['trial.py','merkle.py']:
            out.add(base/name,name)
        for name in ['funding.json','roots.json','workload.json']:
            out.add(d/name,name)
        inputs = ['genesis','public','activation','fixture.json']
        for name in inputs+[f'{prefix}{i}' for prefix in ['val-','cat'] for i in range(4)]:
            out.add(d/'net'/name,'net/'+name)


def verify_evidence():
    for folder, n, limit, end in [
            ('evidence',16,64,'6e2900ea1a21cea331c0ac4790e195bb1fc9d448aab64929cd873279c73f20d0'),
            ('evidence2',12,128,'088c8eeb38615f65a57175c17735ca007e2b15066b2c0f9df41a2bfe047a8600')]:
        subprocess.run([sys.executable,base.parent/'verify.py',base.parent/folder,str(n),end,'--limit',str(limit)],cwd=repo,check=True)


if __name__ == '__main__':
    os.umask(0o077)
    os.chdir(repo)
    d = Path(sys.argv[1]).resolve()
    d.mkdir(mode=0o700)
    verify_evidence()
    runpy.run_path(str(repo/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    merkle.prepare(d)
    subprocess.run(['node',repo/'evm/anchor-fixtures.mjs',d],check=True)
    runpy.run_path(str(repo/'evm/build.py'))['build'](d,package_fn=package)
