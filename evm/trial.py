"""Exercise disposable Rust replicas, both RPC paths, restart and full archive replay."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os, json, subprocess, hashlib, struct, urllib.request, time, shutil
from rpc import Gateway, TAG, GAS, CHAIN_ID, proposal

if not __debug__: raise RuntimeError('assertions required')
sizes=json.loads(Path('load.json').read_text())['sizes']
peak=sizes[-1]==10000
assert sizes in ([100,500,1000,2000,2000,2000,2000],[100,500,1000,2000,5000,10000,10000])
offline=13 if peak else 15
clock=time.monotonic
root=Path('net')
cases=json.loads(Path('cases.json').read_text())
chain=json.loads((root/'fixture.json').read_text())['chain']
assert chain!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
assert shutil.disk_usage('.').free>4*1024**3
A,B,recipient,contract=[cases[k] for k in ['A','B','receiver','contract']]
collector='0x41525105000000000000000000000000000000fe'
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
tip=commit(4,(root/'activation').read_bytes(),seats)
gw=Gateway(run,db(0),210000000 if peak else 60000000)
http=gw.serve()
def rpc(method,*p,bad=None):
    req=json.dumps({'jsonrpc':'2.0','id':7,'method':method,'params':p}).encode()
    answer=json.load(urllib.request.urlopen(f'http://127.0.0.1:{http.server_port}/',req,timeout=10))
    assert answer['id']==7
    if bad:
        assert bad in answer.get('error',{}).get('message',''),answer
        return
    assert 'result' in answer,answer.get('error')
    return answer['result']
def balance(addr):return int(rpc('eth_getBalance',addr,'latest'),16)
def alter(s,i):return s[:i]+('0' if s[i]!='0' else '1')+s[i+1:]
send='eth_sendRawTransaction'
protected='arq_sendProtectedTransaction'
tx_receipt='eth_getTransactionReceipt'
request={'to':contract,'data':cases['read']}
def submit(item):return rpc(protected,item['raw'],item['proof'])
log('start',chain=chain,chain_id=CHAIN_ID,native_height=4,root=tip,token='wGH0ST',gas_price=GAS,
    binary_sha256=hashlib.sha256(Path('arq-local-validator').read_bytes()).hexdigest())
assert int(rpc('eth_chainId'),16)==CHAIN_ID
start=clock()
total=0
for h in range(5,18):
    target=start+(h-5)*5
    time.sleep(max(0,target-clock()))
    active=seats[:3] if h==offline else seats
    with gw.lock:
        if h==5:raw=TAG+Path('funding.json').read_bytes()
        elif 10<=h<=16:raw=TAG+Path(f'batch{h}.json').read_bytes()
        else:raw=proposal(gw.pending)
        prev=tip
        tip=commit(h,raw,active)
        landed=clock()-target
        gw.publish(h,tip,prev)
    if h==offline:
        r=fields(run('replay',root,3,cert(0,h)))
        assert r['root']==tip
    done=clock()-target
    count=len(gw.view['receipts'])
    total+=count
    assert count==[0,1,2,1,0,*sizes,1][h-5]
    assert balance(collector)==gw.gas*GAS
    assert sum(int(x['balance']) for x in gw.view['accounts'].values())==2000*10**18
    log('slot',height=h,count=count,seats=active,parent=prev,root=tip,certified_s=landed,ready_s=done,
        deadline=landed<=5,gas=int(gw.head['gasUsed'],16),fee_units=gw.gas)
    if h==5:
        assert balance(A)==balance(B)==1000*10**18
        assert rpc('arq_accountPolicy',A)=='standard' and rpc('arq_accountPolicy',B)=='protected'
        rpc(send,cases['wrong'],bad='wrong chain')
        rpc(send,cases['overspend'],bad='EVM rejection')
        rpc(send,cases['deployment']+'00',bad='transaction type or length')
        deploy=rpc(send,cases['deployment'])
        assert rpc(tx_receipt,deploy) is None
    if h==6:
        assert rpc(tx_receipt,deploy)['contractAddress']==contract
        assert len(rpc('eth_getCode',contract,'latest'))>2 and int(rpc('eth_call',request,'latest'),16)==0
        assert int(rpc('eth_estimateGas',request),16)>21000
        item=cases['add']
        rpc(send,item['raw'],bad='protected account')
        rpc(protected,item['raw'],alter(item['proof'],4),bad='ML-DSA-87')
        rpc(protected,item['raw'],alter(item['proof'],len(item['proof'])-2),bad='SLH-DSA')
        rpc(protected,cases['changed'],item['proof'],bad='ML-DSA-87')
        rpc(protected,cases['transfer'],item['proof'],bad='unexpected approval')
        assert not gw.pending
        transfer=rpc(send,cases['transfer'])
        add=submit(item)
    if h==7:
        assert rpc(tx_receipt,transfer)['status']=='0x1' and balance(recipient)==5*10**17
        assert len(rpc(tx_receipt,add)['logs'])==1 and int(rpc('eth_call',request),16)==42
        rpc(send,cases['transfer'],bad='EVM rejection')
        rpc(protected,cases['add']['raw'],cases['add']['proof'],bad='EVM rejection')
        log('rejections',tests=['wrong chain','overspend','trailing bytes','protected downgrade','bad ML','bad SLH','changed call','wrong policy','standard replay','protected replay'])
        before=balance(B)
        fail=submit(cases['fail'])
    if h==8:
        receipt=rpc(tx_receipt,fail)
        assert receipt['status']=='0x0' and before-balance(B)==int(receipt['gasUsed'],16)*GAS
        assert int(rpc('eth_call',request),16)==42
        log('contract',deployment=deploy,write=add,revert=fail,value=42)
    if h==16:pay=submit(cases['pay'])
assert rpc(tx_receipt,pay)['status']=='0x1'
assert balance(recipient)==625000000000000000+sum(sizes)*10**9
assert int(rpc('eth_getTransactionCount',A,'latest'),16)==sum(sizes)+2
assert int(rpc('eth_getTransactionCount',B,'latest'),16)==3
assert int(rpc('eth_call',request),16)==42
time.sleep(max(0,start+65-clock()))
log('cadence',elapsed=clock()-start,transactions=total,fee_units=gw.gas,protected_payment=pay)
http.shutdown()
def audit(i):
    record=fields(run('audit-seat',root,i))
    assert record['root']==tip and record['certified_height']=='17'
    return hashlib.sha256((db(i)/'snapshot').read_bytes()).hexdigest()
snapshots=parallel(seats,audit)
assert len(set(snapshots))==1
log('audited',root=tip,snapshot_sha256=snapshots[0],seats=4)
spare=Path('spare')
shutil.copytree(root/'public',spare/'public')
shutil.copytree(root/'genesis',spare/'val-0/db')
for h in range(1,18):
    if h in (7,offline):
        blob=bytearray(cert(0,h).read_bytes())
        blob[-1]^=1
        Path('broken').write_bytes(blob)
        dbfile=spare/'val-0/db/snapshot'
        before=dbfile.read_bytes()
        try:run('replay',spare,0,'broken')
        except RuntimeError as e:assert 'SLH-DSA' in str(e),str(e)
        else:raise AssertionError('bad block accepted')
        assert dbfile.read_bytes()==before
        log('corrupt_rejected',height=h)
    replayed=fields(run('replay',spare,0,cert(0,h)))
assert replayed['root']==tip
log('replayed',height=17,root=tip)
