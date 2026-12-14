"""Staging fault injector. No signing, vote collection, RPC or live assets."""
import hashlib, json, os, resource, shutil, signal, ssl, statistics, subprocess, sys, time
from pathlib import Path
from peer import atomic

seats = range(4)
paths = [Path(f'seat{i}') for i in seats]
workers = {}
last = int(sys.argv[1]) if len(sys.argv)>1 else 27
delay = int(sys.argv[2]) if len(sys.argv)>2 else 20
plan = json.loads(Path('plan.json').read_text())
if not __debug__ or last < 22 or last > max(map(int,plan['schedule'])):
    raise RuntimeError('invalid trial')

def provision():
    trust = ''
    pins = []
    for i,d in enumerate(paths):
        for name in ('public','genesis'):
            shutil.copytree(name,d/name)
        for name in ('arq-node','arq-local-validator','peer.py'):
            shutil.copy2(name,d/name)
        (d/'rounds').mkdir()
        (d/'bodies').mkdir()
        for h in range(4,last+1):
            if i in (h%4,(h+1)%4):
                shutil.copyfile(Path('bodies')/str(h),d/'bodies'/str(h))
        subprocess.run(['openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256',
                        '-nodes','-days','1','-subj',f'/CN=trial-{i}','-out','peer.pem',
                        '-keyout','peer.key'],cwd=d,check=True,stderr=subprocess.DEVNULL)
        cert = (d/'peer.pem').read_text()
        trust += cert
        pins.append(hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest())
    assert len(set(pins)) == 4
    plan.update(pins=pins,start=time.time()+2,last=last,delay_ms=delay,
                endpoints=[['127.0.0.1',39120+i] for i in seats])
    for i,d in enumerate(paths):
        (d/'trust.pem').write_text(trust)
        (d/'config.json').write_text(json.dumps(dict(plan,seat=i)))

def launch(i):
    d=paths[i]
    with (d/'events').open('a') as log:
        workers[i]=subprocess.Popen([sys.executable,'-B','peer.py'],cwd=d,stdout=log,
                                    start_new_session=True,stdin=subprocess.DEVNULL)

def kill(i):
    p=workers.pop(i)
    if p.poll() is None:
        os.killpg(p.pid,signal.SIGKILL)
    p.wait()

def events(i):
    return [json.loads(s) for s in (paths[i]/'events').read_text().splitlines()]

def wait_for(condition,timeout=14):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if any(p.poll() is not None for p in workers.values()):
            raise RuntimeError('peer exited')
        if condition():
            return
        time.sleep(.025)
    raise RuntimeError('timeout at '+str([len(events(i))+3 for i in seats]))

def wait_height(height):
    wait_for(lambda:all(len(events(i)) >= height-3 for i in workers))
    current=[events(i)[height-4] for i in workers]
    assert all(x['h']==height for x in current) and len({x['root'] for x in current})==1
    print('height',height,'online',sorted(workers),'max work s',
          round(max(x['end']-x['begin'] for x in current),3),flush=True)

def faults():
    wait_height(4)
    wait_height(5)
    for i in seats:
        h=6+3*i
        kill(i)
        wait_height(h)
        wait_height(h+1)
        launch(i)
        wait_height(h+2)
        assert all(events(i)[x-4]['mode']=='replay' for x in (h,h+1))
    # Stop a signer after it has durably published a prevote.
    wait_for(lambda:(paths[0]/'rounds/18/resume-0-prevote').exists())
    kill(0)
    wait_height(18)
    launch(0)
    wait_height(19)
    for i,d in enumerate(paths):
        atomic(d/'cut',('2 3' if i<2 else '0 1').encode())
    time.sleep(11)
    assert all(len(events(i))==16 for i in seats)
    for i,d in enumerate(paths):
        assert (d/f'rounds/20/resume-{i}-prevote').exists()
        assert not (d/f'rounds/20/resume-{i}-precommit').exists()
        assert not (d/f'val-{i}/blocks/20').exists()
    print('2:2 halted safely; healing',flush=True)
    for d in paths:
        (d/'cut').unlink()
    for h in range(20,last+1):
        wait_height(h)

def check():
    rows=[events(i) for i in seats]
    for i,d in enumerate(paths):
        subprocess.run(['./arq-local-validator','audit-seat','.',str(i)],check=True,cwd=d)
        assert [x['h'] for x in rows[i]] == list(range(4,last+1))
        assert all(3<=x['cat']<=4 and 3<=x['pre']<=4 for x in rows[i])
    for group in zip(*rows):
        assert len({x['root'] for x in group})==1
    # The third durable commit marks observed quorum. Report partition gaps separately.
    times=[sorted(x['end'] for x in group)[2] for group in zip(*rows)]
    intervals={h:round(times[h-4]-times[h-5],4) for h in range(5,last+1)}
    intervals_normal=[v for h,v in intervals.items() if h not in (20,21)]
    work=[x['end']-x['begin'] for row in rows for x in row if x['mode']=='vote' and x['h']!=20]
    print(json.dumps(dict(heights=len(times),transfers=1+sum(h%3+1 for h in range(5,last+1)),
          intervals=intervals,mean_s=statistics.mean(intervals_normal),max_work_s=max(work),
          replays=sum(x['mode']=='replay' for row in rows for x in row),
          bytes_per_block=statistics.mean(x['bytes'] for row in rows for x in row),
          rss_kib=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss,
          start=plan['start'],end=time.time())),flush=True)
    assert max(work)<5 and max(intervals_normal)<6 and min(intervals_normal)>4

if __name__=='__main__':
    os.umask(0o077)
    provision()
    try:
        for i in seats:
            launch(i)
        faults()
    finally:
        for i in list(workers):
            kill(i)
    check()
