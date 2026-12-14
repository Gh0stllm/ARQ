"""Read-only Contabo drill. No voting keys, no endorsements and no live writes.
Each seat must select an authentic body and match independent four-seat replay.
"""
import concurrent.futures as cf
import hashlib
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import threading
import time

import peer as p
import dispatch
from coordination import CHAIN, require
from ingress import select


def worker(me, start):
    root=Path.cwd()
    require(not (root/'genesis').exists() and not list(root.rglob('*.arqkey')))
    p.me=me
    p.config=json.loads(Path('../peers.json').read_text())
    require(len(set(p.config['pins']))==12 and p.config['bounded'] is True)
    anchor=json.loads(Path('../input/anchor.json').read_text())
    data=Path('../input/snapshot').read_bytes()
    require(hashlib.sha256(data).hexdigest()==anchor['sha256'])
    first=anchor['height']+1
    p.schedule={str(i):True for i in range(first,first+18)}
    p.others=[i for i in range(12) if i!=me]
    p.links={}
    p.locks={i:threading.Lock() for i in p.others}
    p.home=Path('val-0')
    db=p.home/'db'
    db.mkdir(parents=True)
    (p.home/'blocks').mkdir()
    Path('rounds').mkdir()
    Path('bodies').mkdir()
    Path('receipts').mkdir()
    Path('public').symlink_to('../input/public')
    for name in ('arq-local-validator','arq-node'):
        Path(name).symlink_to('../input/'+name)
    p.atomic(db/'snapshot',data)
    p.client_ctx,p.server_ctx=p.tls(ssl.PROTOCOL_TLS_CLIENT),p.tls(ssl.PROTOCOL_TLS_SERVER)
    parent=anchor['root']
    origin=start-time.time()+time.monotonic()
    with p.Listener(tuple(p.config['endpoints'][me]),p.Handler) as listener, cf.ThreadPoolExecutor(11) as pool:
        threading.Thread(target=listener.serve_forever,daemon=True).start()
        for h in range(first,first+18):
            status=p.status()
            require(status['chain']==CHAIN.hex() and status['root']==parent and int(status['height'])==h-1)
            def execute(data):
                with open('preview.tx','wb') as f:
                    f.write(data)
                fields=p.command(p.V,'preview-batch',db,'preview.tx')
                return dict(chain=CHAIN.hex(),**dict(x.split('=',1) for x in fields.split()))
            def payments(data,receipt):
                require(data.startswith((b'ARQ_TRANSFER_BATCH_V1',b'ARQ_TRANSFER_BATCH_V2')))
            def validate(data):
                row=execute(data)
                dispatch.check(status,h,data,row)
                payments(data,row)
            if me < 4:
                raw=(Path('../input')/str(h)).read_bytes()
                require(raw[:19]==b'ARQ_LOCAL_COMMIT_V2' and int.from_bytes(raw[19:27],'little')==h)
                admission=raw[39:39+int.from_bytes(raw[35:39],'little')]
                dispatch.enqueue('bodies',status,h,admission,execute(admission),payments)
            def unavailable():
                raise LookupError('waiting for admission')
            def source(view):
                return dispatch.source('bodies',h,lambda:p.pull(pool,h,'body',range(4)),
                                       unavailable,validate)
            at=origin+(h-first)*5
            result=select(root,db,p.V,me,h,bytes.fromhex(parent),at,source,
                          lambda n,k:p.pull(pool,n,k,p.others),p.fetch,lambda:False)
            require(result is not None)
            body=result[1]
            receipt=execute(body)
            archive=Path('../input')/str(h)
            selected=time.monotonic()-at
            subprocess.run([p.V,'replay-round','.', '0',archive,'rounds/'+str(h)],
                           check=True,stdout=subprocess.DEVNULL,timeout=20)
            tip=p.status()
            require(int(tip['height'])==h)
            parent=tip['root']
            stored=p.home/'blocks'/str(h)
            dispatch.publish('receipts',status,h,body,receipt,tip,stored)
            packed=subprocess.check_output(['zstd','-q','-3','-c',stored])
            require(subprocess.check_output(['zstd','-q','-d','-c'],input=packed)==archive.read_bytes())
            print(json.dumps(dict(h=h,seat=me,root=parent,bytes=len(body),view=result[0],
                                  select_ms=round(selected*1000),total_ms=round((time.monotonic()-at)*1000),
                                  compressed=len(packed),voting=False)),flush=True)
        time.sleep(2)


def host(group,start):
    require(group in range(3) and time.time()<start)
    children=[]
    try:
        for i in range(4*group,4*group+4):
            children.append(subprocess.Popen([sys.executable,'-B','../fleet_host.py','worker',str(i),str(start)],
                                             cwd='seat'+str(i)))
        while any(c.poll() is None for c in children):
            require(all(c.poll() in (None,0) for c in children))
            time.sleep(.2)
        require(all(c.returncode==0 for c in children))
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
            child.wait()


if __name__=='__main__':
    os.umask(0o077)
    if len(sys.argv)==4 and sys.argv[1]=='worker':
        worker(int(sys.argv[2]),int(sys.argv[3]))
    else:
        host(int(sys.argv[1]),int(sys.argv[2]))
