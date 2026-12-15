"""Single-writer successor admission. The scanner cannot enqueue transactions."""
import hashlib,json,os,tempfile,time
from pathlib import Path
import fleet
import successor_admission as admit
from instant_link import BOX,DEPOSIT,PREFIX,enabled,policy,require,ROOT
from instant_observer import load,save
from import_deposits import instant_box

INBOX=Path('/var/lib/arq-epoch12/seat-0/instant-inbox')
PUBLIC=Path('/var/lib/arq-instant-credits')
INBOUND=Path('/var/lib/arq-instant-inbound')
PAYOUTS=Path('/var/lib/arq-instant-payouts')

def snapshots():
    nodes=[]
    for host,path in enumerate([ROOT/'public.json',INBOX/'1',INBOX/'2']):
        msg=load(path)
        require(msg['host']==host and abs(time.time()-msg['at'])<12)
        s=msg['scan']
        require(s['active'] and s['escrow']==instant_box and abs(time.time()-s['at']/1000)<18)
        nodes.append(msg)
    require(max(x['height'] for x in nodes)-min(x['height'] for x in nodes)<=2)
    return nodes

def broadcast(body):
    policy(body)
    with tempfile.NamedTemporaryFile() as f:
        f.write(body)
        f.flush()
        admit.submit(Path(f.name),internal=True)
    tx=hashlib.sha3_256(body).hexdigest()
    row=load(fleet.STATE/'receipts'/tx)
    require(row['tx']==tx and row['success']=='true')
    return int(row['height'])

def credit(path,peers):
    job=load(path)
    body=bytes.fromhex(job.pop('body'))
    tx=hashlib.sha3_256(body).hexdigest()
    require(path.stem==job['deposit_id'] and job['escrow']==instant_box and job['tx']==tx)
    require(body==PREFIX+bytes.fromhex(job['recipient'])+int(job['units']).to_bytes(16,'little')+bytes.fromhex(job['proof']))
    require(len(peers)==3 and all(tx in p['ready'] for p in peers))
    job['height']=broadcast(body)
    save(PUBLIC/path.name,job)

def drain():
    view=json.loads(fleet.run('arq-local-validator','live-view',fleet.STATE/'val-0/db'))
    if not view.get('pendingReturn'):return False
    body=bytes.fromhex(view['pendingReturn'])
    require(len(body)==3481 and body[114]==10 and body[115:135]==BOX and body[34:46]==b'ARQ-EVM-0001')
    broadcast(body)
    return True

def run():
    while True:
        try:
            opened=enabled() and not fleet.BRIDGE_PAUSE.exists()
            if opened and drain():continue
            peers=snapshots()
            height=min(p['scan']['height'] for p in peers)
            status=dict(escrow=instant_box,active=opened,height=height,at=int(time.time()*1000))
            for folder in (INBOUND,PUBLIC):save(folder/'status.json',status,True)
            if opened:
                for path in sorted((ROOT/'jobs').glob('*.json')):
                    if not (PUBLIC/path.name).exists():
                        try:credit(path,peers)
                        except Exception as ex:print('Credit pending',type(ex).__name__,flush=True)
        except Exception as ex:print('Queue waiting',type(ex).__name__,flush=True)
        time.sleep(.45)

if __name__=='__main__':run()
