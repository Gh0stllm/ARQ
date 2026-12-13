"""Make an isolated Linux fleet archive on the build machine, with ONLY disposable keys."""
from pathlib import Path
import os,runpy,subprocess,sys,tarfile
if not __debug__: raise RuntimeError('assertions required')
bench=runpy.run_path(str(Path(__file__).with_name('stress-category5.py')))['bench']
d=Path(sys.argv[1]).resolve()
d.mkdir(mode=0o700)
multi='--multi' in sys.argv
bench(d,0,export=True,multi=multi)
target='x86_64-unknown-linux-musl'
env={**os.environ,'CARGO_TARGET_DIR':str(d/'target'),'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld','CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS':'-C target-cpu=x86-64-v3'}
cmd=['cargo','build','--locked','--offline','--release','--target',target,'-p','arq-local-validator','--features','large-batches']
for options in [['-p','arq-node','--bins'],['--example','batch-load']]:
    subprocess.run(cmd+options,cwd=d,env=env,check=True)
release=d/'target'/target/'release'
with tarfile.open(d/'trial.tgz','w:gz') as archive:
    for f in ['arq-node','arq-local-validator','examples/batch-load']:
        archive.add(release/f,Path(f).name)
    if multi:
        for i in [1,2,3]:
            archive.add(d/f'net/sender{i}.arqkey',f'net/sender{i}.arqkey')
    for f in ['public','genesis','fixture.json','activation','sender.arqkey']+[f'{name}{i}' for name in ['val-','cat'] for i in range(4)]:
        archive.add(d/'net'/f,'net/'+f)
print('Disposable benchmark package',d/'trial.tgz')
