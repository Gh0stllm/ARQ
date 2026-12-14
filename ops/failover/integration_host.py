"""Three-host continuous scheduler rehearsal using disposable genesis and keys only."""
import hashlib,json,os,signal,subprocess as sp,sys,time,shutil,socket,struct
from pathlib import Path
import coordination as c
import proof_archive as pa
import publish,admit,fleet,successor_admission
from dispatch import once

def run(*args):
    return sp.check_output(args,text=True,timeout=10).strip()

def fields(output):
    return dict(t.split('=',1) for t in output.split() if '=' in t)

def log(*items):
    print(*items,flush=True)

def stop(i):
    child=procs.pop(i)
    os.killpg(child.pid,signal.SIGTERM)
    child.wait(timeout=4)

def start(i):
    folder=Path(f'seat{i}')
    procs[i]=sp.Popen([sys.executable,'-B','../scheduler.py',str(i),str(release)],
                      cwd=folder,start_new_session=True,env=dict(os.environ,CREDENTIALS_DIRECTORY=str(folder.resolve())),
                      stdout=(folder/'events').open('a'))

def wait(h):
    deadline=epoch+5*(h-4)+32
    while time.time()<deadline:
        if not all(child.poll() is None for child in procs.values()):
            raise RuntimeError('scheduler failed')
        if all(len((Path(f'seat{i}')/'events').read_text().splitlines())>=h-3 for i in procs):
            return
        time.sleep(.018)
    raise TimeoutError(h)

def sign(h):
    who=plan['signers'][0]
    account=fields(run('./arq-node','account','val-0/db',who))
    name=Path(f'payment-{h}')
    run('./arq-wallet','sign','client.arqkey',plan['chain'],who,account['nonce'],'0',
        str(h),'7000','1',name,'transfer',plan['receiver'],str(h))
    return name.read_bytes()

def send(h):
    data=sign(h)
    client,server=socket.socketpair()
    with client,server:
        client.sendall(struct.pack('!I',len(data))+data)
        client.shutdown(socket.SHUT_WR)
        status,row=admit.handle(server)
    if status!=200 or int(row['height'])!=h or row['tx']!=c.digest(data).hex():
        raise ValueError((h,status,row.get('error')))
    log('wallet',h,row['tx'])

def inspect():
    for i in ids:
        home=Path(f'seat{i}/val-{i}')
        rows=[json.loads(x) for x in (home.parent/'events').read_text().splitlines()]
        assert [r['height'] for r in rows[:21]]==list(range(4,25))
        for row in rows[:21]:
            h=row['height']
            from retention import read
            raw=read(home/'blocks'/str(h))
            if group and h<=22:
                assert (home/'blocks'/f'{h}.zst').is_file() and not (home/'blocks'/str(h)).exists()
            body,votes=pa.unpack(raw,h)
            assert row['tx']==c.digest(body).hex()
            packed=sp.check_output(['zstd','-q','-3','-c'],input=raw)
            assert sp.check_output(['zstd','-q','-d','-c'],input=packed)==raw
            receipt=home/'receipts'/str(h)
            assert fields(receipt.read_text())['root']==row['root']
            log('row',i,h,row['root'],row['tx'],hashlib.sha256(receipt.read_bytes()).hexdigest(),
                row['mode'],len(votes),raw[39+len(body)],receipt.stat().st_mtime)
        output=fields(run('./arq-local-validator','audit-successors',home.parent,
                      'genesis/transition.bin',home/'blocks','24',str(i)))
        assert output['root']==rows[20]['root'] and output['successor_verified']=='21'
    if group==0:
        for h in range(4,25):
            info=publish.record(h)
            assert info['quorum']==8 and info['validator_count']==12 and len(info['seats'])>=8
            (publish.VIEW/'blocks'/f'{h}.json').write_text(json.dumps(info))
            log('published',h,info['root'],info['action'])
    log('PASS',group)

def main():
    original=fields(run('./arq-node','status','genesis/checkpoint'))
    assert original['height']=='3' and original['chain']==plan['chain']==c.CHAIN.hex()
    assert plan['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    plan.update(first=4,continuous=True,start=epoch,fresh=False,parent=original['root'],
                transition_sha256=hashlib.sha256(Path('genesis/transition.bin').read_bytes()).hexdigest())
    release.write_text(json.dumps(plan))
    pa.ACTIVATION=(4,original['root'],plan['roster'])
    publish.STATE=fleet.STATE=admit.STATE=Path.cwd()
    publish.NODE=Path.cwd()/'arq-node'
    publish.CHAIN=plan['chain']
    fleet.BIN=Path.cwd()
    admit.submit=successor_admission.submit
    publish.VIEW=Path.cwd()/'view'
    for folder in ['bodies','receipts','pending','view/blocks','view/archives']:
        Path(folder).mkdir(parents=True)
    (publish.VIEW/'blocks/3.json').write_text(json.dumps(original))
    for i in ids:
        d=Path(f'seat{i}')
        (d/'rounds').mkdir()
        for f in ('arq-node','arq-local-validator','trust.pem'):
            os.link(f,d/f)
        for f in ('public','bodies'):
            (d/f).symlink_to('../'+f)
        shutil.copytree('genesis',d/'genesis')
    if group==0:
        Path('val-0').symlink_to('seat0/val-0')
        once(Path('bodies/4'),sign(4))
    for i in ids:
        start(i)
    log('ready',group,time.time(),epoch)
    try:
        for h in range(4,25):
            wait(h)
            log('reached',h,time.time())
            if group==0 and h in (4,5,20,22):
                send(h+1)
            if h==6+4*group:
                for i in ids:stop(i)
                log('down',group,time.time())
                time.sleep(11.5)
                log('up',group,time.time())
                for i in ids:start(i)
            if h==18:
                off=ids[:2] if group<2 else ids[:1]
                for i in off:stop(i)
                assert time.time()<epoch+75
                time.sleep(max(0,epoch+82-time.time()))
                for i in procs:
                    assert not Path(f'seat{i}/val-{i}/blocks/19').exists()
                log('halted',group)
                time.sleep(max(0,epoch+84-time.time()))
                for i in off:start(i)
    finally:
        for i in list(procs):stop(i)
    inspect()

if __name__=='__main__':
    group,epoch=map(int,sys.argv[1:])
    plan=json.loads(Path('plan.json').read_text())
    release=Path('release.json').resolve()
    ids=list(range(group*4,group*4+4))
    procs={}
    main()
