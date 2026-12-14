"""Compile the candidate only in a fresh, disposable four-seat chain."""
import hashlib, os, runpy, sys, tarfile
from pathlib import Path

here=Path(__file__).resolve().parent
parent=here.parent/'consensus'
root=here.parents[2]
digest='c886effc2f09e63bbf9419a8136fab49dba22a578c24885f63c5f483de75ad3e'
size=1674376800
width=32*1024*1024
parts=(size+width-1)//width

def manifest(path):
    if path.stat().st_size!=size: raise ValueError('wrong image size')
    total=hashlib.sha256()
    hashes=[]
    with path.open('rb') as stream:
        while b:=stream.read(width):
            total.update(b)
            hashes.append(hashlib.sha3_256(b).hexdigest())
    if total.hexdigest()!=digest: raise ValueError('unexpected model')
    return ''.join(line+'\n' for line in hashes)

def changed(path,pairs):
    s=path.read_text()
    for old,new in pairs:
        if s.count(old)!=1: raise ValueError(old)
        s=s.replace(old,new)
    return s

def build(d,model):
    os.umask(0o077)
    if not __debug__ or d.exists():raise ValueError('use a fresh private directory with assertions enabled')
    hashes=manifest(model)
    d.mkdir(mode=0o700)
    env=runpy.run_path(str(parent/'build.py'))
    runpy.run_path(str(root/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    src=d/'crates/state/src'
    (src/'qwen_chunks.txt').write_text(hashes)
    pin=runpy.run_path(str(parent/'manifest.py'))
    f=src/'qwen_execution.rs'
    f.write_text(changed(f,[(pin['MODEL'],digest),('1_107_409_472',str(size))]))
    target=env['build'](d)
    (d/'manifest.py').write_text(changed(parent/'manifest.py',[(pin['MODEL'],digest),(str(pin['SIZE']),str(size))]))
    (d/'trial.py').write_text(changed(parent/'trial.py',[
        ("Path('/opt/arq-qwen')","Path('runtime').resolve()"),
        ("['parts']=='34'",f"['parts']=='{parts}'")]))
    (d/'workers.py').write_text(changed(parent/'workers.py',[('len(manifest)==34',f'len(manifest)=={parts}')]))
    with tarfile.open(d/'candidate.tgz','w:gz') as t:
        for name in ('arq-wallet','arq-node','arq-local-validator'):
            t.add(d/'target'/target/'release'/name,name)
        for name in ['fixture.json','public','genesis','sender.arqkey','activation']+[
                prefix+str(i) for prefix in ('val-','cat') for i in range(4)]:
            t.add(d/'net'/name,'net/'+name)
        for name in ['trial.py','manifest.py','workers.py']: t.add(d/name,name)
        for name in ['qwen_chunks.txt','qwen_decode.py']: t.add(src/name,name)
        t.add(parent/'stress.py','stress.py')
        t.add(here/'exercise.py','exercise.py')
    print('Ready',parts,'parts')
if __name__=='__main__':build(Path(sys.argv[1]).resolve(),Path(sys.argv[2]))
