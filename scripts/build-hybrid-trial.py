"""Cross-build a private disposable validator fleet and two independent standbys."""
import os, sys, runpy, hashlib, subprocess, tarfile
from pathlib import Path

def package(d,draw=False):
    net=d/'net'
    public=net/'public'
    keys=b''.join((net/f'cat{i}/key.pub').read_bytes() for i in range(4))
    roles=b''.join((public/f'{name}-{i}').read_bytes() for i in range(4) for name in ['peer','vote'])
    pin=hashlib.sha3_256(b'ARQ_TRIAL_MEMBERS_V1'+roles+keys).hexdigest()
    issuer=d/'mock-issuer'
    if not draw and not issuer.exists():
        subprocess.run([d/'target/release/arq-cat5','keygen',issuer],check=True,stdout=subprocess.DEVNULL)
    target='x86_64-unknown-linux-musl'
    env={**os.environ,'CARGO_TARGET_DIR':str(d/'target'),'ARQ_TRIAL_MEMBERS':pin,
         'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld',
         'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS':'-C target-cpu=x86-64-v3'}
    if not draw:
        env['ARQ_TRIAL_ISSUER']=(issuer/'key.pub').read_bytes().hex()
    for options in [['-p','arq-node','--bins'],['--example','batch-load']]:
        subprocess.run(['cargo','build','--locked','--offline','--release','--target',target,
                        '-p','arq-local-validator','--features','random-committee' if draw else 'hybrid-trial']+options,cwd=d,env=env,check=True)
    release=d/'target'/target/'release'
    for i in range(12 if draw else 34):
        path=d/f'standby-{i}'/f'val-{i}' if draw or i<2 else d/'extra'/str(i-2)/'val-0'
        if path.exists():
            continue
        path.mkdir(parents=True,mode=0o700)
        for key in ['peer','vote','miner']:
            subprocess.run([d/'target/release/arq-wallet','keygen','ml',path/(key+'.arqkey')],check=True,stdout=subprocess.DEVNULL)
        subprocess.run([d/'target/release/arq-cat5','keygen',path/'cat'],check=True,stdout=subprocess.DEVNULL)
        (path/'cat/key.sec').rename(path/'cat/arq-cat5.key')
    with tarfile.open(d/'hybrid.tgz','w:gz') as archive:
        for name in ['arq-node','arq-local-validator','examples/batch-load']:
            archive.add(release/name,Path(name).name)
        for name in ['public','genesis','fixture.json','activation','sender.arqkey']+[
            f'{prefix}{i}' for prefix in ['val-','cat'] for i in range(4)]+[f'sender{i}.arqkey' for i in range(1,4)]:
            archive.add(net/name,'net/'+name)
        for i in range(12 if draw else 2):
            archive.add(d/f'standby-{i}',f'standby-{i}')
        for i in range(0 if draw else 32):
            src=d/'extra'/str(i)/'val-0'
            for f in ('peer.arqkey','vote.arqkey','miner.arqkey','cat/key.pub'):
                archive.add(src/f,f'extra/{i}/val-0/{f}')
        if draw:
            archive.add(Path(__file__).with_name('committee.py'),'committee.py')
        else:
            archive.add(issuer,'mock-issuer')
        archive.add(Path(__file__).resolve().parents[1]/'miner/enroll.py','client.py')
        archive.add(Path(__file__).resolve().parents[1]/'ops/enrollment/gateway.py','gateway.py')
        archive.add(Path(__file__).with_name('stress-enrollment.py'),'enroll.py')
        archive.add(Path(__file__).with_name('contabo-hybrid-trial.py'),'run.py')
    print('Private package',d/'hybrid.tgz','founding roster',pin)

if __name__=='__main__':
    if not __debug__:raise RuntimeError('assertions required')
    d=Path(sys.argv[1]).resolve()
    d.mkdir(mode=0o700)
    runpy.run_path(str(Path(__file__).with_name('stress-category5.py')))['bench'](d,0,export=True,multi=True)
    package(d,'--draw' in sys.argv[2:])
