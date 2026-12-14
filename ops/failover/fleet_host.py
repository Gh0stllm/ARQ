"""Contabo staging worker. Only local disposable processes are stopped."""
from pathlib import Path
import hashlib, itertools, json, os, shutil, signal, subprocess, sys, time
from cold import digest,pack,restore

k=int(sys.argv[1])
start=int(sys.argv[2])
last=24
ids=list(range(4*k,4*k+4))
plan=json.loads(Path('plan.json').read_text())
threshold=plan.get('voting_threshold',9)
if threshold not in (8,9):
    raise ValueError("unknown staging quorum")
checkpoint=plan.get('checkpoint')
offset=checkpoint['height']-3 if checkpoint else 0
if checkpoint:
    assert threshold==8 and offset>0 and len(checkpoint['roots'])==22
    print('checkpoint',checkpoint['height'],checkpoint['transfers'],checkpoint['roots'][-1],flush=True)
plan.update(start=start,first=4+offset,last=last+offset)
if not __debug__ or k not in range(3) or len(plan['pins'])!=12 or start-time.time()<1:
    raise RuntimeError("invalid host, roster or start time")
workers={}
def folder(i):
    return Path(f'seat{i}')

def launch(i):
    d=folder(i)
    with (d/'events').open('a') as log:
        workers[i]=subprocess.Popen([sys.executable,'-B','peer.py'],cwd=d,stdout=log,
                                    start_new_session=True,stdin=subprocess.DEVNULL)

def stop(i):
    p=workers.pop(i)
    if p.poll() is None:
        os.killpg(p.pid,signal.SIGKILL)
    p.wait()

def rows(i):
    return [json.loads(s) for s in (folder(i)/'events').read_text().splitlines()]

def wait(h):
    deadline=max(start,time.time())+24
    while time.time()<deadline:
        if any(p.poll() is not None for p in workers.values()):
            raise RuntimeError('worker exited')
        if all(len(rows(i))>=h-3 for i in workers):
            group=[rows(i)[h-4] for i in workers]
            assert len({r['root'] for r in group})==1
            if checkpoint:
                assert all(r['h']==h+offset and r['root']==checkpoint['roots'][h-3] for r in group)
            print('commit',h,'local workers',len(group),'max seconds',
                  round(max(r['work'] for r in group),3),flush=True)
            return
        time.sleep(.04)
    for i in workers:
        bus=folder(i)/'rounds'/str(h+offset)
        if bus.is_dir():
            print('waiting', i,h, sorted(f.name for f in bus.iterdir() if not f.name.startswith('resume-')),
                  {phase:len(list(bus.glob('resume-*-'+phase))) for phase in ('selection','prevote','precommit','cat5')},flush=True)
    raise RuntimeError('timeout '+str({i:len(rows(i))+3 for i in workers}))

def prepare():
    for i in ids:
        d=folder(i)
        if plan.get('approvals'):
            # Disposable secp256k1 material. No key is transported to another host.
            with (d/'trial-bridge.key').open('xb') as f:
                f.write(os.urandom(32))
                f.flush()
                os.fsync(f.fileno())
        for f in ('arq-local-validator','arq-node','trust.pem','peer.py'):
            os.link(f,d/f)
        if plan.get('fresh'):
            os.link('proposals.py',d/'proposals.py')
            if plan.get('joint'):
                for f in ('agreement.py','coordination.py','joint_peer.py','ingress.py','seat_service.py'):
                    os.link(f,d/f)
        for f in (('genesis','public') if plan.get('fresh') else ('genesis','public','bodies')):
            shutil.copytree(f,d/f)
        (d/'rounds').mkdir()
        (d/'config.json').write_text(json.dumps(dict(plan,seat=i)))
        launch(i)

def inject():
    # In the eight-vote trial, keep one host down for two complete blocks.
    # A separate five-seat outage must stop finality with only seven voters.
    for h in range(4,last+1):
        wait(h)
        if h in (6,10,14) and (h-6)//4==k:
            for i in ids:
                stop(i)
            cut=time.time()
            time.sleep(11.5 if threshold==8 else 10)
            print('host gap',h,cut,time.time(),flush=True)
            for i in ids:
                launch(i)
        if h==18 and threshold==8:
            halted=ids[:2] if k<2 else ids[:1]
            for i in halted:
                stop(i)
            cut=time.time()
            # Every host must still be short of quorum during inspection.
            # A relative sleep followed by an immediate restart raced the
            # slowest host's assertion. Keep a separate shared restore time.
            inspect_at=start+81.5
            resume_at=start+84
            assert cut < start+75
            time.sleep(max(0,inspect_at-time.time()))
            for i in workers:
                if plan.get('fresh'):
                    assert (folder(i)/'rounds/19/promise').exists()
                    assert not (folder(i)/'rounds/19/candidate.tx').exists()
                else:
                    assert (folder(i)/f'rounds/{19+offset}/resume-{i}-prevote').exists()
                assert not (folder(i)/f'rounds/{19+offset}/resume-{i}-precommit').exists()
                assert not (folder(i)/f'val-{i}/blocks/{19+offset}').exists()
            checked=time.time()
            assert checked<resume_at-.5
            print('minority checked',cut,checked,flush=True)
            time.sleep(max(0,resume_at-time.time()))
            print('minority gap',cut,time.time(),flush=True)
            for i in halted:
                launch(i)
        elif h==18:
            stop(ids[0])
        if h==20 and threshold==9:
            launch(ids[0])

def audit():
    states=[]
    for i in ids:
        d=folder(i)
        subprocess.run(['./arq-local-validator','audit-seat','.',str(i)],check=True,cwd=d)
        if checkpoint or plan.get('joint'):
            result=subprocess.check_output(['./arq-local-validator','audit-successors','.',
                    'genesis/transition.bin',f'val-{i}/blocks',str(last+offset),str(i)],text=True,cwd=d)
            fields=dict(pair.split('=',1) for pair in result.split())
            assert fields==dict(successor_verified='21',height=str(last+offset),
                                root=checkpoint['roots'][-1] if checkpoint else rows(i)[-1]['root'],activated='false')
            print('joint replay',i,fields['height'],fields['root'],flush=True)
        events=rows(i)
        assert [r['h'] for r in events]==list(range(4+offset,last+offset+1))
        assert all(threshold<=r['pre']<=12 and threshold<=r['cat']<=12 for r in events)
        if plan.get('fresh'):
            assert len(set(r['payment'] for r in events))==len(events)
            if plan.get('selection'):
                checks=0
                for event in events:
                    if event['mode']!='vote':
                        continue
                    path=d/'rounds'/str(event['h'])
                    files=[path/f'resume-{j}-selection' for j in range(12)]
                    present=[j for j,file in enumerate(files) if file.is_file() and file.stat().st_size==3311]
                    assert len(present)>=8 and i in present
                    checks+=1
                print('selection',i,checks,flush=True)
            print('payments',json.dumps([[i,r['h'],r['view'],r['sender'],r['amount'],r['payment']]
                                         for r in events]),flush=True)
        if plan.get('approvals'):
            for row in events:
                if 'approval' not in row:
                    continue
                _,slot,_,_,_=row['approval']
                if 'collected' in row:
                    for j in range(12):
                        if i==j or j//4==(slot-7)//4:
                            continue
                        copies=folder(i)/f'rounds/{slot}/approval-{j}'
                        assert copies.is_file()
                print('approval',json.dumps([*row['approval'],row.get('collected')]),flush=True)
        states.append([r['root'] for r in events])
        print('events',json.dumps([[i,r['h'],round(r['wall'],4),r['mode'],r['pre'],r['cat'],
                                    round(r['work'],4)] for r in events]),flush=True)
    assert all(chain==states[0] for chain in states)
    print('history',digest(json.dumps(states[0]).encode()),flush=True)
    blocks=folder(ids[0])/f'val-{ids[0]}/blocks'
    raw=[(blocks/str(h+offset)).read_bytes() for h in range(4,last+1)]
    m,pieces=pack(4+offset,raw)
    expected=dict(enumerate(raw,4+offset))
    for i,j in itertools.combinations(range(4),2):
        assert restore(m,digest(m),{i:pieces[i],j:pieces[j]})==expected
    print('compression',sum(map(len,raw)),len(m)+len(pieces[0]),'six pairs ok',flush=True)
    if plan.get('instant'):
        # One public archive per outage, exported by a host that stayed online.
        # Include the preceding state root as an independent local checkpoint.
        import base64
        from proposals import BURNS
        h=BURNS[(k+1)%3]
        assert all(event['mode'] in ('vote','replay') for event in rows(ids[0]))
        print('burn',h,states[0][h-5],states[0][h-4],
              base64.b64encode(expected[h]).decode('ascii'),flush=True)
    print('PASS',k,flush=True)

os.umask(0o077)
try:
    prepare()
    print('ready',k,time.time(),start,'quorum',threshold,flush=True)
    inject()
finally:
    for i in list(workers):
        stop(i)
audit()
