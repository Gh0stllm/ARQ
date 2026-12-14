"""Continuous successor slot scheduling, independent of the disposable traffic generator.

The caller owns the exclusive seat lock, authenticated connections, local Rust
worker and pinned handover. The admission mount is read-only to peer processes.
"""
import hashlib
import json
import os
from pathlib import Path
import struct
import tempfile
import time

from coordination import CHAIN, SET, digest, require
from dispatch import source
from ingress import select


def validate_release(config, checkpoint, transition):
    first = config['first']
    require(type(first) is int and 5 < first < 2**53 and
            type(config['start']) is int and config['start'] > 0)
    require(config['chain'] == CHAIN.hex() == checkpoint['chain'] and
            config['committee'] == SET.hex() and
            config['parent'] == checkpoint['root'] and
            int(checkpoint['height']) == first-1)
    require(config['continuous'] is True and not config.get('delay_ms'))
    require(config['joint'] is True and config['bounded'] is True and
            config['voting_threshold'] == 8 and not config.get('fresh'))
    require(hashlib.sha256(transition).hexdigest() == config['transition_sha256'])
    require(len(config['pins']) == len(set(config['pins'])) == 12 and
            all(len(pin)==64 and bytes.fromhex(pin).hex()==pin for pin in config['pins']))
    require(len(config['endpoints'])==12 and len(set(map(tuple,config['endpoints'])))==12)


class Heights:
    """Expose no traffic outside this epoch or above the next local height."""
    def __init__(self, first, height):
        require(height >= first)
        self.first, self.next = first, height

    def __contains__(self, key):
        return (isinstance(key,str) and key.isascii() and key.isdigit() and len(key)<=16
                and self.first<=int(key)<=self.next and str(int(key))==key)


def idle(height, parent):
    require(len(parent)==32 and height>=5)
    return b'ARQ_EMPTY_BLOCK_V1'+CHAIN+struct.pack('<Q',height)+parent


def maintenance(worker, body):
    # Enforce the same pause on proposals from any host. No bridge credits
    # without a separately verified witness path for the new committee.
    require(not body.startswith(b'ARQ_GH0ST_DEPOSIT_V1'))
    if body.startswith(b'\x01\x00'):
        require(len(body)>114 and body[114] not in (8,10))
    if body.startswith(b'ARQ_EVM_LIVE_V1'):
        with tempfile.NamedTemporaryFile() as f:
            f.write(body)
            f.flush()
            fields=dict(x.split('=',1) for x in worker.command(
                worker.V,'preview-batch',worker.home/'db',f.name).split())
        require(fields['tx']==digest(body).hex() and fields['success']=='true')
        to=json.loads(bytes.fromhex(fields['output']))['to']
        require(to is None or (isinstance(to,str) and len(to)==42 and
                to.lower()!='0x41525101000000000000000000000000000000fc'))


def choose(worker, pool, height, parent, target):
    me = worker.me
    bus = Path('rounds')/str(height)
    def policy(data):
        maintenance(worker,data)
    def from_queue(view):
        return source('bodies',height,
                      lambda:worker.pull(pool,height,'body',[i for i in range(4) if i!=me]),
                      lambda:idle(height,parent),policy)
    return select('.',worker.home/'db',worker.V,me,height,parent,target,from_queue,
                  lambda n,k:worker.pull(pool,n,k,worker.others),worker.fetch,
                  lambda:worker.catch_up(pool,height,bus),policy=policy)


def run(worker, pool, release, *, limit=None):
    first,start=release['first'],release['start']
    require(worker.config == release and worker.quorum==8 and
            worker.me in range(12) and worker.others==[i for i in range(12) if i!=worker.me])
    checkpoint=dict(x.split('=',1) for x in worker.command(
        './arq-node','status','genesis/checkpoint').split())
    validate_release(release,checkpoint,Path('genesis/transition.bin').read_bytes())
    origin=time.monotonic()+start-time.time()
    next_slot=origin
    count=0
    while limit is None or count<limit:
        tip=worker.status()
        height=int(tip['height'])+1
        require(height==worker.schedule.next and tip['chain']==CHAIN.hex())
        parent=bytes.fromhex(tip['root'])
        nominal=origin+5*(height-first)
        time.sleep(max(0,max(nominal,next_slot)-time.monotonic()))
        bus=Path('rounds')/str(height)
        selected=choose(worker,pool,height,parent,nominal)
        mode='replay'
        if selected is not None:
            now=time.monotonic()
            slot=worker.rejoin_slot(origin,now) if now-nominal>=5 else now
            # After an outage the election may finish before the selected slot.
            # Wait for that boundary before asking Rust to enforce its release time.
            if slot>now:
                time.sleep(slot-now)
            when=worker.release_time(start,first,height,origin,slot)
            mode=worker.finalize(pool,height,bus,when)
            next_slot=worker.after_publication(origin,slot)
        after=worker.status()
        require(int(after['height'])==height and after['chain']==CHAIN.hex())
        row=dict(x.split('=',1) for x in (worker.home/'receipts'/str(height)).read_text().split())
        require(row['height']==str(height) and row['root']==after['root']
                and row['chain']==after['chain'] and row['success']=='true')
        if mode=='vote':
            require(row['tx']==digest(selected[1]).hex())
        if worker.me>=4 and height>=first+2:
            from retention import compress
            old=worker.home/'blocks'/str(height-2)
            if old.exists():
                compress(old)
        worker.schedule.next=height+1
        print(json.dumps(dict(height=height,mode=mode,seat=worker.me,root=row['root'],
                              tx=row['tx'])),flush=True)
        count+=1


def serve(seat, release_path):
    import concurrent.futures
    import fcntl
    import ssl
    import threading
    import peer as worker
    from seat_service import Seat

    os.umask(0o077)
    require(seat in range(12))
    with open('seat.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        require(release_path.is_absolute() and release_path.is_file()
                and release_path.stat().st_uid==0 and release_path.stat().st_mode & 0o022 == 0)
        config=json.loads(release_path.read_bytes())
        worker.config=config
        worker.me=seat
        worker.home=Path(f'val-{seat}')
        worker.others=[i for i in range(12) if i!=seat]
        worker.links={}
        worker.locks={i:threading.Lock() for i in worker.others}
        worker.quorum=8
        checkpoint=dict(x.split('=',1) for x in worker.command(
            './arq-node','status','genesis/checkpoint').split())
        validate_release(config,checkpoint,Path('genesis/transition.bin').read_bytes())
        handoff=dict(x.split('=',1) for x in worker.command(
            worker.V,'verify-handoff','genesis/checkpoint','genesis/transition.bin').split())
        require(handoff['endorsements']=='verified' and int(handoff['first'])==config['first']
                and handoff['root']==config['parent'])
        worker.schedule=Heights(config['first'],int(worker.status()['height'])+1)
        pem=Path('peer.pem').read_text()
        require(hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()==config['pins'][seat])
        key=Path(os.environ['CREDENTIALS_DIRECTORY'])/'peer.key'
        worker.client_ctx=worker.tls(ssl.PROTOCOL_TLS_CLIENT,key)
        worker.server_ctx=worker.tls(ssl.PROTOCOL_TLS_SERVER,key)
        worker.resident=Seat(worker.V,'.',seat)
        try:
            with worker.Listener(tuple(config['endpoints'][seat]),worker.Handler) as server:
                threading.Thread(target=server.serve_forever,daemon=True).start()
                try:
                    with concurrent.futures.ThreadPoolExecutor(11) as pool:
                        run(worker,pool,config)
                finally:
                    server.shutdown()
        finally:
            worker.resident.close()


if __name__=='__main__':
    import sys
    require(len(sys.argv)==3)
    serve(int(sys.argv[1]),Path(sys.argv[2]))
