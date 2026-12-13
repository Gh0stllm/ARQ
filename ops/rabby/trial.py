"""Run against the packaged service inside a private network namespace."""
import json, time, statistics, subprocess, http.client, hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

def request(q):
    c=http.client.HTTPConnection('127.0.0.1',18792,timeout=5)
    try:
        c.request('POST','/rabby/rpc',json.dumps(q),{'Content-Type':'application/json'})
        res=c.getresponse()
        assert res.status==200
        return json.load(res)
    finally:
        c.close()
def msg(name,*args):
    return dict(jsonrpc='2.0',method=name,params=args,id=1)
def read(name,*args):
    data=request(msg(name,*args))
    assert 'result' in data,data
    return data['result']
def exercise():
    for i in range(60):
        try:
            if read('eth_chainId')=='0x415251': break
        except (ConnectionError,AssertionError):
            time.sleep(.15)
    else: raise RuntimeError('No certified head')
    f=read('arq_getFinality')
    assert f['readOnly'] and len(set(f['seats']))>=3 and f['precommits']>=3
    public='609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73'
    a=read('arq_getWatchAddress',public)
    assert a=='0x'+hashlib.sha3_256(b'ARQ_RABBY_VIEW_V1'+bytes.fromhex(f['chain']+public)).hexdigest()[-40:]
    account=read('arq_getAccount',a)
    assert account['id']==public and int(account['native'])>0
    token='0x4152510000000000000000000000000000000001'
    assert int(read('eth_call',dict(to=token,data='0x313ce567'),'latest'),16)==9
    assert int(read('eth_call',dict(to=token,data='0x70a08231'+a[2:].zfill(64)),'latest'),16)==int(account['wrapped'])
    assert int(read('eth_getBalance',a,'latest'),16)==int(account['native'])*10**9
    for method in ['eth_sendRawTransaction','eth_sendTransaction','eth_sign','personal_sign','wallet_sendCalls','eth_estimateGas','eth_signTypedData_v4']:
        assert 'error' in request(msg(method,'0x1234'))
    assert 'error' in request([]) and 'error' in request([msg('eth_chainId')]*25)
    def batch(i):
        start=time.monotonic()
        q=[msg('eth_chainId'),msg('eth_getBalance',a,'latest'),msg('eth_getBlockByNumber','latest',False),msg('arq_getFinality')]
        for j,item in enumerate(q): item['id']=j
        rows=request(q)
        assert [row['id'] for row in rows]==list(range(4))
        chain,bal,block,info=[row['result'] for row in rows]
        assert chain=='0x415251' and int(bal,16)>0
        assert int(block['number'],16)==info['height'] and block['stateRoot']=='0x'+info['root']
        return (time.monotonic()-start)*1000
    with ThreadPoolExecutor(8) as pool:
        latencies=sorted(pool.map(batch,range(1000)))
    heights=[f['height']]
    until=time.monotonic()+25
    while len(heights)<4 and time.monotonic()<until:
        info=read('arq_getFinality')
        assert info['height']>=heights[-1]
        if info['height']!=heights[-1]:
            assert info['parent']==f['root'] and info['height']==heights[-1]+1
            heights.append(info['height'])
            f=info
        time.sleep(.25)
    assert len(heights)==4
    print(json.dumps(dict(batches=len(latencies),requests=len(latencies)*4,clients=8,median_ms=round(statistics.median(latencies),3),
                          p95_ms=round(latencies[949],3),heights=heights,blocked_methods=7,checks='passed')))
if __name__=='__main__':
    if not __debug__: raise RuntimeError('assertions required')
    p=subprocess.Popen(['node','server.cjs'])
    try:exercise()
    finally:p.terminate();p.wait(timeout=5)
