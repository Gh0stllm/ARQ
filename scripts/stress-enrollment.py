"""Exercise signed applications over HTTP inside the private test network."""
import concurrent.futures
import hashlib
import http.client
import json
import os
import sqlite3
import subprocess
import threading
import time
from pathlib import Path

import gateway
import client


def prepare(val, root, candidates, standby, run, log):
    def registry():
        return gateway.Registry('queue.sqlite', val, root)
    reg = registry()
    listener = gateway.server(reg)
    worker = threading.Thread(target=listener.serve_forever, daemon=True)
    worker.start()

    def request(body=None, suffix=''):
        c = http.client.HTTPConnection('127.0.0.1',listener.server_port,timeout=10)
        try:
            c.request('GET' if body is None else 'POST',gateway.PREFIX+suffix,body,
                      {'Content-Type':'application/octet-stream'})
            response=c.getresponse()
            return response.status,json.loads(response.read())
        finally:
            c.close()

    ids=[row['candidate'] for row in candidates]
    apps=[standby(i)/'signed.application' for i in range(2)]
    for i,app in enumerate(apps):
        run(val,'hybrid-apply',standby(i),i,app)
        code,receipt=request(app.read_bytes())
        assert code==201 and receipt['candidate']==ids[i] and receipt['status']=='pending'
        assert set(receipt)=={'candidate','status','window','staging'}
        assert client.request(*client.application(app),port=listener.server_port)==receipt
        assert client.request(ids[i],port=listener.server_port)==receipt
    log('public_applications',accepted=len(apps))
    first=apps[0].read_bytes()
    assert request(first[:-1]+bytes([first[-1]^1]))[0]==422
    assert request(b'x'*60001)[0]==413
    assert request(first, '/approve')[0]==404
    assert request(first[:-1])[0]==422
    assert request(first+b'x')[0]==422
    assert request(first[:32]+bytes([first[32]^1])+first[33:])[0]==422
    log('intake_rejections',cases=['altered signature','oversize','HTTP approval','truncated','trailing','wrong chain'])
    # Real signatures with fresh candidate keys, then repeated and malformed requests.
    def send(i):
        if i < 32:
            app=Path('extra')/str(i)/'signed.application'
            run(val,'hybrid-apply',app.parent,0,app)
            code,row=request(app.read_bytes())
            assert code==201
            return row['candidate']
        if i%5==0:
            assert request(first[:i%100+1])[0]==422
        else:
            code,row=request(apps[i%2].read_bytes())
            assert code==200 and row['candidate']==ids[i%2]
        return None
    start=time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        results=list(pool.map(send,range(1000)))
    assert len(set(results)-{None})==32
    with reg.connect() as db:
        assert db.execute('SELECT COUNT(*) FROM applications').fetchone()==(34,)
    log('intake_stress',requests=len(results),unique=32,malformed=193,retries=775,elapsed=time.monotonic()-start)
    # Only this mock reviewer process receives the synthetic issuer directory.
    def issue(i,op,name):
        path=Path(name)
        subprocess.run(['./'+val,'hybrid-attest',root,'2',apps[i],op,path],check=True,timeout=30,
                       env={'ARQ_MOCK_ISSUER_DIR':'mock-issuer'},stdout=subprocess.DEVNULL)
        return path.read_bytes()
    op1,op2=os.urandom(32).hex(),os.urandom(32).hex()
    token=issue(0,op1,'first.credential')
    conflict=issue(1,op1,'conflict.credential')
    for wrong in (token[:-1]+bytes([token[-1]^1]),conflict):
        try:reg.approve(ids[0],wrong)
        except ValueError:pass
        else:raise AssertionError('untrusted approval')
    reg.approve(ids[0],token)
    try:reg.approve(ids[1],conflict)
    except sqlite3.IntegrityError:pass
    else:raise AssertionError('duplicate operator approved')
    assert request(None,'/'+ids[1])[1]['status']=='pending'
    log('rejected',test='second application under reserved operator ID')
    token2=issue(1,op2,'second.credential')
    reg.approve(ids[1],token2)
    assert all(request(None,'/'+i)[1]['status']=='approved' for i in ids)
    listener.shutdown()
    listener.server_close()
    worker.join()
    reg=registry()
    for i,h in enumerate((5,9)):
        candidate,credential=reg.select(h)
        assert candidate==ids[i] and reg.select(h)==(candidate,credential)
        (standby(i)/f'val-{i}'/'operator.credential').write_bytes(credential)
    assert reg.select(13) is None
    log('queue_restored',windows=[5,9],unverified_waiting=32)
    return reg
