"""Four disposable seats, native and EVM payments, no live RPC access."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import os
import shutil
import struct
import sys
import subprocess
import time

from attach import EXTRA, PREFIX, EVM, SMALL, attach
from merkle import batch, tree, path, verify
from rpc import proposal

if not __debug__:
    raise RuntimeError('assertions required')
root = Path('net')
meta = json.loads((root/'fixture.json').read_text())
chain = meta['chain']
assert chain != '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
seats = range(4)
clock = time.monotonic
validator = 'arq-local-validator'


def log(event, **kw):
    print(json.dumps(dict(event=event,**kw)),flush=True)


def run(*args, seat=0, program=validator, reject=False):
    p = subprocess.run(['./'+program,*map(str,args)],capture_output=True,text=True,timeout=100,
                       env={**os.environ,'CREDENTIALS_DIRECTORY':f'net/cat{seat}'})
    if reject:
        assert p.returncode > 0 and 'Error:' in p.stderr
        return p.stderr[:160]
    if p.returncode:
        raise RuntimeError(p.stderr[:240])
    return p.stdout.strip()


def fields(s):
    return dict(x.split('=',1) for x in s.split() if '=' in x)


def db(i):
    return root/f'val-{i}/db'


def cert(i,h):
    return root/f'val-{i}/blocks/{h}'


def guard():
    state = json.loads(Path('/run/arq-qwen-guard/health.json').read_bytes())
    assert -0.1 <= time.time()-state['published'] < 7 and state['block']['votes'] == 4
    return state['height']


def parallel(fn):
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(fn,seats))


def commit(h, body):
    bus = root/str(h)
    bus.mkdir()
    (bus/'participants').write_text('0 1 2 3')
    (bus/'candidate.tx').write_bytes(body)
    results = parallel(lambda i:run(root,i,bus,seat=i))
    elapsed = clock()
    assert len(set(results)) == 1
    info = fields(results[0])
    assert int(info['height']) == h and info['votes'] == '4'
    for i in seats:
        b = cert(i,h).read_bytes()
        height,_,size = struct.unpack_from('<QQI',b,19)
        assert b[:19] == b'ARQ_LOCAL_COMMIT_V2' and height == h and b[39:39+size] == body
        idx = 39+size
        assert b[idx] == 4
        idx += 1+4*3312
        assert b[idx] == 4 and len(b) == idx+1+4*34622
        assert sorted(b[idx+1+202+j*34622] for j in seats) == list(seats)
    return info['root'],elapsed


def preview(database,body):
    Path('preview').write_bytes(body)
    r = fields(run('preview-batch',database,'preview'))
    assert r['tx'] == hashlib.sha3_256(body).hexdigest()
    return r


def invalid_checks(payments, payload):
    body = attach(payments,payload)
    assert len(body) == len(payments)+EXTRA
    assert attach(payments) == attach(payments,b'bad') == payments
    full = SMALL + bytes(60000-len(SMALL))
    assert attach(full,payload) == full
    for bad in [body[:EXTRA],body[:EXTRA]+body,body+b'!',body[:-1]+bytes([body[-1]^1]),
                PREFIX+b'1ARQQ1'+bytes(4)+payload[9:]+payments,
                PREFIX+b'1'+payload[:9]+bytes(32)+payments,
                PREFIX+b'E'+payload+EVM+b'[]']:
        Path('bad').write_bytes(bad)
        run('preview-batch',db(0),'bad',reject=True)
    log('negative',rejected=7,payment_fallback=True)


def audit(i):
    state = fields(run('audit-seat',root,i))
    assert int(state['certified_height']) == h and state['root'] == tip
    for who,field,amount in [('sender','nonce',nonce),('receiver','balance',nonce-1)]:
        acct = fields(run('account',db(i),meta[who],program='arq-node'))
        assert int(acct[field]) == amount
    return hashlib.sha256((db(i)/'snapshot').read_bytes()).hexdigest()


def tamper(first):
    # Start from the previous height. Alter only a root byte after signing.
    spare = Path('spare')
    shutil.copytree(root/'public',spare/'public')
    shutil.copytree(root/'genesis',spare/'val-0/db')
    for k in range(1,first):
        run('replay',spare,0,cert(0,k))
    bad = bytearray(cert(0,first).read_bytes())
    assert bad[39:].startswith(PREFIX)
    bad[39+EXTRA-1] ^= 1
    Path('bad').write_bytes(bad)
    snap = spare/'val-0/db/snapshot'
    before = snap.read_bytes()
    err = run('replay',spare,0,'bad',reject=True)
    assert snap.read_bytes() == before
    valid = fields(run('replay',spare,0,cert(0,first)))
    assert valid['root'] == records[first]['root']
    log('replay',height=first,altered_root_rejected=True,error=err.strip(),original_replayed=True)


log('start',guard=guard(),unix=time.time(),chain=chain,
    binary=hashlib.sha256(Path(validator).read_bytes()).hexdigest())
commit(4,(root/'activation').read_bytes())
commit(5,EVM+Path('funding.json').read_bytes())
receipts = [bytes.fromhex(r) for r in json.loads(Path('roots.json').read_bytes())]
assert len(receipts)==28
evm = json.loads(Path('payments.json').read_bytes())
nonce,evm_index,anchors = 4,0,0
schedule = []
cases = [('native',3),('native',1),('standard',1),('protected',1),
         ('native',3),('native',1000),('native',3000),('native',10000)]
endurance = sys.argv[1:] == ['--endurance']
if endurance:
    # Four complete cycles. The starting order swaps for every successive pair.
    cases += [('native',n) for n in [3,1,2,3,3,2,1,100,500,1000,3000,2,3]*4]
for pair,(kind,n) in enumerate(cases):
    for anchored in (pair%2==0,pair%2!=0):
        h = 6+len(schedule)
        dest = Path(f'pay{h}')
        tx = None
        if kind=='native':
            run(root/'sender.arqkey',chain,meta['receiver'],nonce,h,n,dest,program='batch-load')
            nonce += n
        else:
            item = evm['payments'][evm_index]
            dest.write_bytes(proposal([item['entry']]))
            tx = item['hash']
            evm_index += 1
        leaves = batch(anchors,receipts) if anchored else None
        anchors += int(anchored)
        schedule.append((h,kind,n,dest,tx,leaves))
invalid_checks(Path('pay6').read_bytes(),tree(receipts)[0])
records = {}
start = clock()
log('timed_start',unix=time.time(),guard=guard())
for h,kind,n,dest,tx,leaves in schedule:
    target = start+(h-6)*5
    time.sleep(max(0,target-clock()))
    observed = guard()
    pay = dest.read_bytes()
    info = {}
    payload = None
    if leaves:
        mark = clock()
        payload,levels = tree(leaves)
        info.update(tree_s=clock()-mark,count=len(leaves),payload=payload.hex())
    body = attach(pay,payload)
    assert body.endswith(pay) and len(body)-len(pay) == (EXTRA if leaves else 0)
    shutil.copytree(db(0),f'prior{h}')
    predicted = preview(db(0),body)
    checked = clock()-target
    tip,done = commit(h,body)
    assert predicted['root']==tip
    if tx:
        view = json.loads(run('evm-view',db(0)))
        r, = view['receipts']
        assert r['status']=='0x1' and r['transactionHash']==tx and r['to']==evm['receiver']
        assert int(view['accounts'][r['to']]['balance']) == (h-9)*10**9
        info['evm_hash'] = tx
    records[h] = dict(height=h,kind=kind,n=n,root=tip,guard=observed,gas=int(predicted['gas']),
                      payment_bytes=len(pay),extra=len(body)-len(pay),digest=predicted['tx'],
                      preview_s=checked,commit_s=done-target,deadline=done-target<=5,**info)
    log('block',**records[h])
    if done-target > (5 if endurance else 7):
        raise RuntimeError('staging overrun')
if endurance:
    time.sleep(max(0,start+len(schedule)*5-clock()))
log('timed_end',unix=time.time(),guard=guard())
# Replay payment-only alternatives against the exact pre-block snapshots off the timed path.
total = 0
for height,kind,n,dest,tx,leaves in schedule:
    if leaves:
        plain = preview(f'prior{height}',dest.read_bytes())
        row = records[height]
        assert plain['root']==row['root'] and int(plain['gas'])==row['gas']
        assert plain['tx'] != row['digest']
        payload,levels = tree(leaves)
        assert payload.hex()==row['payload']
        for j,leaf in enumerate(leaves):
            assert verify(payload,leaf,j,path(levels,j))
        total += len(leaves)
        log('matched',height=height,root=plain['root'],gas=int(plain['gas']),payment_digest=plain['tx'])
tamper(6)
snapshots = parallel(audit)
assert len(set(snapshots))==1
history = run('inspect-archive',root,h).splitlines()
assert sum(' transfer ' in line for line in history)==nonce-1
assert sum(' evm ' in line for line in history)==5
log('audited',guard=guard(),unix=time.time(),height=h,seats=4,root=tip,snapshot=snapshots[0],
    native=nonce-4,evm=evm_index,anchors=anchors,paths=total)
