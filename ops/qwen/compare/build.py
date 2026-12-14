"""Separate test ledgers. Never modifies the production source or enrollment."""
import json,os,re,runpy,sys,tarfile
from pathlib import Path
here=Path(__file__).resolve().parent
root=here.parents[2]
q=here.parent/'consensus'
models=json.loads((here/'models.json').read_text())
changed=runpy.run_path(str(here.parent/'four/build.py'))['changed']

def create(d,index,hashes):
    if not __debug__ or d.exists() or index not in range(4):raise ValueError('fresh trial only')
    os.umask(0o077)
    spec=models[index]
    parts=(spec['size']+33554431)//33554432
    if not 0<parts<256 or not re.fullmatch(r'([0-9a-f]{64}\n){'+str(parts)+'}',hashes):raise ValueError('bad manifest')
    d.mkdir(mode=0o700)
    runpy.run_path(str(root/'scripts/stress-category5.py'))['bench'](d,0,export=True)
    pin=runpy.run_path(str(q/'manifest.py'))
    # A distinct kernel and model hash for each private ledger. Keep the
    # worker bound longer than a slot to measure misses instead of hiding them.
    src=d/'crates/state/src'
    (src/'qwen_chunks.txt').write_text(hashes)
    vocab=[248320,248320,262208,200064][index]
    f=src/'qwen_execution.rs'
    f.write_text(changed(f,[(pin['MODEL'],spec['sha256']),('1_107_409_472',str(spec['size'])),('151936',str(vocab))]))
    k=src/'qwen_decode.py'
    k.write_text(changed(k,[('151936',str(vocab)),('timeout=18','timeout=90'),('cache_prompt=True','cache_prompt=False')]))
    target=runpy.run_path(str(q/'build.py'))['build'](d)
    (d/'manifest.py').write_text(changed(q/'manifest.py',[(pin['MODEL'],spec['sha256']),(str(pin['SIZE']),str(spec['size']))]))
    (d/'trial.py').write_text(changed(q/'trial.py',[
        ("Path('/opt/arq-qwen')","Path('runtime').resolve()"),
        ("['parts']=='34'",f"['parts']=='{parts}'"),
        ("start,stamp,drift=wait_slot(epoch,index)","start,stamp,drift=clock(),time.time(),0")]))
    (d/'workers.py').write_text(changed(q/'workers.py',[
        ('len(manifest)==34',f'len(manifest)=={parts}'),
        ("'-ub','1'","'-ub','128'"),("'-t','1','-tb','1'","'-t','2','-tb','2'"),
        ("'--cache-prompt'","'--no-cache-prompt'")]))
    (d/'model.json').write_text(json.dumps(dict(spec,index=index,parts=parts,vocab=vocab)))
    with tarfile.open(d/'candidate.tgz','w:gz') as t:
        for name in ('arq-wallet','arq-node','arq-local-validator'):
            t.add(d/'target'/target/'release'/name,name)
        for name in ['fixture.json','public','genesis','sender.arqkey','activation']+[
                prefix+str(i) for prefix in ('val-','cat') for i in range(4)]:
            t.add(d/'net'/name,'net/'+name)
        for name in ['trial.py','manifest.py','workers.py','model.json']:t.add(d/name,name)
        for name in ['qwen_chunks.txt','qwen_decode.py']:t.add(src/name,name)
        t.add(q/'stress.py','stress.py')
        t.add(here/'exercise.py','exercise.py')
        t.add(here.parent/'four/compare.py','questions.py')
    print('Ready',spec['name'],flush=True)
if __name__=='__main__':create(Path(sys.argv[1]).resolve(),int(sys.argv[2]),Path(sys.argv[3]).read_text())
