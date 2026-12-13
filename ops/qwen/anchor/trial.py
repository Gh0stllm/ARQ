"""Offline trial using isolated validator databases and a loopback gateway."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import os
import struct
import subprocess
import time

from merkle import batch, tree, path, verify
from rpc import Gateway, TAG, GAS, proposal

if not __debug__:
    raise RuntimeError("assertions required")
clock = time.monotonic
root = Path("net")
chain = json.loads((root/"fixture.json").read_text())["chain"]
assert chain != "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
def log(event,**fields):print(json.dumps(dict(event=event,**fields)),flush=True)
def run(*args,seat=0):
    proc=subprocess.run(['./arq-local-validator',*map(str,args)],env={**os.environ,'CREDENTIALS_DIRECTORY':f'net/cat{seat}'},
                        text=True,capture_output=True,timeout=110)
    if proc.returncode:raise RuntimeError(proc.stderr[:200])
    return proc.stdout.strip()
def parallel(ids,fn):
    with ThreadPoolExecutor(4) as pool:return list(pool.map(fn,ids))
def db(i):return root/f'val-{i}/db'
def cert(i,h):return root/f'val-{i}/blocks/{h}'
def fields(s):return dict(x.split('=',1) for x in s.split() if '=' in x)
def commit(h,raw,online):
    bus=root/str(h)
    bus.mkdir()
    (bus/'participants').write_text(' '.join(map(str,online)))
    (bus/'candidate.tx').write_bytes(raw)
    results=parallel(online,lambda i:run(root,i,bus,seat=i))
    assert len(set(results))==1
    info=fields(results[0])
    assert int(info['height'])==h and int(info['votes'])==len(online)
    for i in online:
        data=cert(i,h).read_bytes()
        assert data[:19]==b'ARQ_LOCAL_COMMIT_V2'
        hh,rnd,size=struct.unpack_from('<QQI',data,19)
        assert h==hh and data[39:39+size]==raw
        off=39+size
        assert data[off]==len(online)
        off+=1+3312*len(online)
        assert data[off]==len(online) and len(data)==off+1+34622*len(online)
        assert sorted(data[off+1+202+j*34622] for j in range(len(online)))==list(online)
    return info['root']
seats=list(range(4))


def validate_paths(roots, payload, levels):
    for i, r in enumerate(roots):
        branch = path(levels, i)
        assert verify(payload, r, i, branch)
        assert not verify(payload, bytes([r[0]^1])+r[1:], i, branch)
        assert not verify(payload, r, i^1, branch)
    p = path(levels, 0)
    for offset in (0, 5, 9):
        bad = bytearray(payload)
        bad[offset] ^= 1
        assert not verify(bad, roots[0], 0, p)
    assert not verify(payload, roots[0], 0, p[:-1])
    assert not verify(payload, roots[0], 0, [bytes(32)] + p[1:])


def reject_bad(entry):
    for idx, reason in [(2,'ML-DSA-87'),(-1,'SLH-DSA-SHAKE-256s')]:
        proof = list(entry['proof'])
        proof[idx] = '0' if proof[idx] != '0' else '1'
        try:
            gw.dispatch('arq_sendProtectedTransaction', [entry['raw'], ''.join(proof)])
        except RuntimeError as e:
            assert reason in str(e), str(e)
        else:
            raise AssertionError('accepted broken approval')
        assert not gw.pending
        log('rejected', signature=reason)


def balance(who):
    return int(gw.dispatch('eth_getBalance',[who,'latest']),16)


def audit(i):
    record = fields(run('audit-seat',root,i))
    assert record['root'] == tip and int(record['certified_height']) == h
    return hashlib.sha256((db(i)/'snapshot').read_bytes()).hexdigest()


def health():
    f = Path('/run/arq-qwen-guard/health.json')
    s = json.loads(f.read_text())
    assert -0.1 <= time.time()-s['published'] < 7 and s['block']['votes'] == 4
    return s['height']


data = json.loads(Path('workload.json').read_text())
protected = json.loads(Path('funding.json').read_text())['protected']
receipts = [bytes.fromhex(r) for r in json.loads(Path('roots.json').read_text())]
assert len(receipts) == 28
log('start',guard=health(),chain=chain,unix=time.time(),
    binary=hashlib.sha256(Path('arq-local-validator').read_bytes()).hexdigest())
tip = commit(4,(root/'activation').read_bytes(),seats)
gw = Gateway(run,db(0),60000000)
prev = tip
tip = commit(5,TAG+Path('funding.json').read_bytes(),seats)
gw.publish(5,tip,prev)
assert gw.dispatch('arq_accountPolicy',[protected]) == 'protected'
reject_bad(data['workload'][0]['entries'][0])
paid = anchors = 0
start = clock()
for h, row in enumerate(data['workload'],6):
    target = start+(h-6)*5
    time.sleep(max(0,target-clock()))
    guard = health()
    n = row['n']
    entries = row['entries']
    meta = {}
    if 'payload' in row:
        roots = batch(anchors,receipts)
        built = clock()
        payload, levels = tree(roots)
        meta['tree_s'] = clock()-built
        assert row['payload'] == '0x'+payload.hex()
        assert bytes.fromhex(entries[-1]['raw'][2:]).count(payload) == 1
        if h == 6:
            assert gw.dispatch('arq_sendProtectedTransaction',
                               [entries[-1]['raw'],entries[-1]['proof']]) == row['hash']
            assert gw.pending == entries
        anchors += 1
    prev = tip
    tip = commit(h,proposal(entries),seats)
    landed = clock()-target
    gw.publish(h,tip,prev)
    ready = clock()-target
    paid += n
    assert len(entries) == n+int('payload' in row) == len(gw.view['receipts'])
    assert all(r['status']=='0x1' for r in gw.view['receipts'])
    assert len(gw.receipts) == paid+anchors
    assert balance(data['receiver']) == paid*10**9
    assert balance('0x41525105000000000000000000000000000000fe') == gw.gas*GAS
    if 'payload' in row:
        r = gw.dispatch('eth_getTransactionReceipt',[row['hash']])
        assert r['blockHash']=='0x'+tip and int(r['transactionIndex'],16)==n
        assert r['from']==r['to']==protected
        validate_paths(roots, payload, levels)
        meta.update(tx=row['hash'],calldata=row['payload'],gas=int(r['gasUsed'],16),paths=len(roots))
    log('slot',height=h,payments=n,root=tip,guard=guard,certified_s=landed,ready_s=ready,
        checked_s=clock()-target,deadline=ready<=5,**meta)
snapshots = parallel(seats,audit)
assert len(set(snapshots)) == 1 and anchors == 7 and paid == 7208
log('audited',guard=health(),seats=4,height=h,root=tip,snapshot=snapshots[0],
    unix=time.time(),payments=paid,anchors=anchors)
