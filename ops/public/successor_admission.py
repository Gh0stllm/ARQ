"""Signed wallet ingress for the pinned successor release, with bridge maintenance.

The protected bodies directory is shared read-only with the four admission
peers. Only the local verifier's post-commit records can complete a request.
"""
import json
from pathlib import Path
import shutil
import tempfile
import time
from coordination import CHAIN, digest
from dispatch import enqueue, once
from proof_archive import profile, successor_record
import fleet


def preview(state, path, body, parent):
    if body.startswith(b'ARQ_EVM_LIVE_V1'):
        line=fleet.run('arq-local-validator','preview-batch',state/'val-0/db',path)
    elif body[:2]==b'\x01\x00' and len(body)>114:
        with tempfile.TemporaryDirectory() as tmp:
            shutil.copyfile(state/'val-0/db/snapshot',Path(tmp)/'snapshot')
            line=fleet.run('arq-node','submit',tmp,path)
    else:
        raise ValueError('Expected a signed wallet transaction')
    row=fleet.fields(line)
    row['chain']=parent['chain']
    return row


def submit(path, *, internal=False):
    state=fleet.STATE
    body=path.read_bytes()
    if not 0 < len(body) <= 60000:
        raise ValueError('Invalid envelope length')
    tx=digest(body).hex()
    index=state/'receipts'/tx
    with fleet.lock(state/'submit.lock',wait=True):
        parent=fleet.status(0)
        height=int(parent['height'])+1
        if profile(height)[:2]!=(12,8) or parent['chain']!=CHAIN.hex():
            raise RuntimeError('Successor not active')
        if index.exists():
            row=json.loads(index.read_bytes())
            if row['tx']!=tx or row['chain']!=CHAIN.hex() or int(row['height'])>=height:
                raise RuntimeError('Receipt index mismatch')
            return
        attempts=state/'pending'/tx
        if attempts.exists():
            for item in attempts.iterdir():
                old=int(item.name)
                if old>=height:
                    continue
                try:
                    existing,row,_,_=successor_record(state,old,CHAIN.hex())
                except FileNotFoundError as exc:
                    raise RuntimeError('Unresolved previous submission') from exc
                if existing==body:
                    once(index,json.dumps(row,sort_keys=True).encode())
                    return
        if internal and body.startswith(b'ARQ_GH0ST_DEPOSIT_V1'):
            from instant_link import policy
            policy(body)
            receipt=fleet.fields(fleet.run('arq-local-validator','preview-deposit',state,path))
            receipt['chain']=parent['chain']
        else:
            receipt=preview(state,path,body,parent)
        fleet.check_bridge(body,receipt)
        if body[:2]==b'\x01\x00' and len(body)>114 and body[114] in (8,10):
            from instant_link import policy
            policy(body)
        if body.startswith(b'ARQ_EVM_LIVE_V1') and receipt.get('output'):
            destination=json.loads(bytes.fromhex(receipt['output']))['to']
            if destination and destination.lower()==fleet.RETURN_GATEWAY:
                from instant_link import policy
                policy(body,destination)
        if fleet.status(0)!=parent:
            raise RuntimeError('Parent changed during admission')
        queue=state/'bodies'
        if (queue/str(height)).exists() and (queue/str(height)).read_bytes()!=body:
            raise BlockingIOError('Slot occupied')
        attempts.mkdir(mode=0o700,exist_ok=True)
        fleet.sync(attempts.parent)
        once(attempts/str(height),bytes.fromhex(tx))
        enqueue(queue,parent,height,body,receipt,fleet.check_bridge)
        until=time.monotonic()+12
        while time.monotonic()<until:
            try:
                committed,row,_,_=successor_record(state,height,CHAIN.hex())
            except FileNotFoundError:
                time.sleep(.05)
                continue
            if committed!=body:
                raise RuntimeError('Another proposal won this height')
            for name in ('height','chain','tx','root','gas','success','output','events','deployed'):
                if receipt.get(name,'')!=row[name]:
                    raise RuntimeError('Local execution disagrees with admission')
            once(index,json.dumps(row,sort_keys=True).encode())
            return
        raise RuntimeError('Awaiting a verified receipt')
