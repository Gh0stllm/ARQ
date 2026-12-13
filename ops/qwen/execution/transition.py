"""Run after portable-upload in a fresh disposable staging unit. Never point at live state."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import json, os, struct, subprocess, time
from gate import decode
from trial import (account, audit, blob, check_tip, commit, clock, log, meta, pay, prefix,
                   sha, sign, tag, wait_slot, chain, archive, check_file, WIDTH, MODEL)
from workers import reconstruct, stop
from qwen_execution import TUNED

if not __debug__ or tag!=b'ARQ_QWEN_STEP_2':
    raise RuntimeError('disposable portable ledger required')

def run():
    folder=Path.cwd()/'sockets'
    folder.mkdir(mode=0o700)
    os.environ['ARQ_KERNEL_DIR']=str(folder)
    processes=[]
    def start(model,version):
        for seat in range(4):
            sock=folder/f'{version}-{seat}'
            p=subprocess.Popen(['./kernel',model,'serve',sock])
            processes.append(p)
            until=clock()+45
            while not sock.is_socket():
                if p.poll() is not None or clock()>until:raise RuntimeError('worker failed')
                time.sleep(.05)
    try:
        reconstruct()
        start('restored.gguf','seat')
        tip=check_tip()
        nonce=int(account(meta['sender'])['nonce'])
        assert int(tip['height'])==38 and tip['parts']=='34'
        prompt=json.loads(Path('prompt.json').read_text())
        expected=json.loads(Path('expected.json').read_text())
        epoch=None
        def step(tuned,prior):
            nonlocal tip,nonce,epoch
            with ThreadPoolExecutor(4) as pool:
                preds=list(pool.map(lambda seat:decode(folder,seat,prompt+prior,20,tuned=tuned),range(4)))
            assert len(set(preds))==1
            if tuned:assert list(preds[0])==expected[len(prior):len(prior)+20]
            h=int(tip['height'])+1
            if not prior:epoch=clock()
            begin,stamp,drift=wait_slot(epoch,len(prior)//20)
            if not prior:
                n=120 if tuned else 20
                args=b'ARQ_QWEN_OPEN_1'+bytes([n,len(prompt)])+struct.pack('<%dI'%len(prompt),*prompt)
                raw=sign(nonce,h,100000+80000*len(prompt)+110000*n,'call',TUNED if tuned else MODEL,0,args.hex())
                op=bytes([0])+blob(raw)
                nonce+=1
            else:
                op=bytes([5])+bytes.fromhex(tip['request'])+bytes([len(prior)])
            body=prefix(h,tip['root'])+op+bytes([20])+blob(pay(nonce,h,3))
            root=commit(h,body)
            nonce+=3
            tip=check_tip()
            assert tip['root']==root and tip['updated']==('11' if tuned else '0')
            out=list(map(int,tip['tokens'].split(',')))
            assert out==prior+list(preds[0])
            log('run',height=h,root=root,tuned=tuned,ids=list(preds[0]),seconds=clock()-begin,started=stamp,votes=4)
            return out
        step(False,[])
        assert tip['active']=='false'
        image=Path('/opt/arq-q20-v2/candidate.gguf')
        check_file(image,TUNED)
        manifest=Path('qwen_tuned_chunks.txt').read_text().splitlines()
        begin=max(clock(),epoch+5)
        with image.open('rb') as f:
            for n in range(11):
                stamp,wall,drift=wait_slot(begin,n)
                f.seek((22+n)*WIDTH)
                data=f.read(WIDTH)
                assert sha(data)==manifest[22+n]
                h=40+n
                root=commit(h,prefix(h,tip['root'])+bytes([2,34+n])+data+blob(pay(nonce,h,1)))
                nonce+=1
                tip=check_tip()
                assert tip['root']==root and int(tip['updated'])==n+1
                log('replace',height=h,root=root,index=22+n,seconds=clock()-stamp,started=wall,votes=4)
        with open('tuned.gguf','xb') as out:
            for part,digest in enumerate(manifest):
                h=40+part-22 if 22<=part<=32 else 5+part
                with archive(0,h).open('rb') as source:
                    source.seek(39+89)
                    data=source.read(min(WIDTH,1107409472-part*WIDTH))
                assert sha(data)==digest
                out.write(data)
        check_file(Path('tuned.gguf'),TUNED)
        start('tuned.gguf','tuned')
        tokens=[]
        for i in range(6):
            tokens=step(True,tokens)
        assert tokens==expected and tip['active']=='false'
        audit(56,tip['root'])
        log('complete',root=tip['root'],model=TUNED,chain=chain,height=56)
    finally:
        for p in processes:stop(p)

if __name__=='__main__':run()
