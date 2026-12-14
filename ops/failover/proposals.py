"""Single-decree Paxos for crash-only staging. TLS pins identify each peer.
Locks are scoped to one height and parent. Only the Rust verifier can finalize.
"""
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import time

SIZE=3473
BURNS=(7,11,15)
BURN_SIZE=3481
QUORUM=8
TIMEOUT=.58


def leader(height,view):
    # Adjacent proposers live on different hosts.
    turn=height-7+view
    return 4*(turn%3)+(turn//3)%4


def validate_state(payload):
    row=json.loads(payload)
    if type(row)!=list or len(row)!=3:
        raise ValueError('bad promise')
    view,accepted,raw=row
    if type(view)!=int or type(accepted)!=int or not 0<=view<=1000000 or not -1<=accepted<=view:
        raise ValueError('bad view')
    if type(raw)!=str or len(raw) not in ((2*SIZE,2*BURN_SIZE) if accepted>=0 else (0,)) or bytes.fromhex(raw).hex()!=raw:
        raise ValueError('bad proposal')
    return row


def inherited(promises,view):
    eligible=[row for i,row in promises.items() if 0<=i<12 and row[0]==view]
    if len(eligible)<QUORUM:
        raise ValueError('missing promises')
    highest=max(row[1] for row in eligible)
    values={row[2] for row in eligible if row[1]==highest}
    if len(values)!=1:
        raise ValueError('conflicting accepted values')
    return bytes.fromhex(values.pop())


def chosen(rows):
    by_ballot={}
    for seat,(_,n,value) in rows.items():
        if 0<=seat<12 and n>=0:
            by_ballot.setdefault((n,value),set()).add(seat)
    winners=[key for key,voters in by_ballot.items() if len(voters)>=QUORUM]
    if len(winners)>1:
        raise ValueError('conflicting decisions')
    return winners[0] if winners else None


def client(config,me,h,db,bus,view):
    # Separate disposable funding account per staging machine. Generate after
    # admission opens so neither the block bytes nor amounts are prearranged.
    out=bus/f'client-{view}'
    if not out.exists():
        who=config['signers'][me//4]
        status=subprocess.check_output(['./arq-node','account',db,who],text=True,timeout=2)
        nonce=dict(x.split('=',1) for x in status.split())['nonce']
        with tempfile.TemporaryDirectory(dir=bus) as tmp:
            tx=Path(tmp)/'tx'
            action=['trial-burn'] if config.get('instant') and h in BURNS else ['transfer',config['receiver']]
            subprocess.run(['../arq-wallet','sign','../client.arqkey',config['chain'],who,
                nonce,'0',str(h),'7000','1',tx,*action,str(1+secrets.randbelow(1000000))],
                stdout=subprocess.DEVNULL,timeout=2,check=True)
            tx.replace(out)
    return out.read_bytes()


def preview(raw,db,h,instant=False):
    size,tag=(BURN_SIZE,10) if instant and h in BURNS else (SIZE,1)
    if len(raw)!=size or raw[114]!=tag or int.from_bytes(raw[82:90],'little')!=h:
        return False
    with tempfile.TemporaryDirectory() as tmp:
        stage=Path(tmp)
        shutil.copyfile(db/'snapshot',stage/'snapshot')
        (stage/'payment').write_bytes(raw)
        result=subprocess.run(['./arq-node','submit',stage,stage/'payment'],capture_output=True,text=True,timeout=3)
        return result.returncode==0 and 'success=true' in result.stdout.split()


def select(p,pool,h,bus,target):
    me=p.me
    db=p.home/'db'
    state=bus/'promise'
    offer=bus/'offer'
    saved=bus/'candidate.tx'
    if saved.is_file():
        return 'vote'
    local=validate_state(state.read_bytes()) if state.is_file() else [0,-1,'']
    until=time.monotonic()+28
    retry=0
    validated=set()
    while time.monotonic()<until:
        now=time.monotonic()
        if now>target+1 and now>retry:
            retry=now+.65
            if p.catch_up(pool,h,bus):
                return 'replay'
        view=max(local[0],int(max(0,now-target)/TIMEOUT))
        if not state.exists() or local[0]<view:
            local[0]=view
            p.atomic(state,json.dumps(local).encode())
        rows={me:local}
        for i,b in p.pull(pool,h,'promise',p.others):
            try:
                rows[i]=validate_state(b)
            except (ValueError,TypeError):
                continue
        decision=chosen(rows)
        if decision:
            n,value=decision
            raw=bytes.fromhex(value)
            if value not in validated and not preview(raw,db,h,p.config.get("instant")):
                raise ValueError('invalid payment decision')
            p.atomic(saved,raw)
            p.atomic(bus/'selected',str(n).encode())
            return 'vote'
        who=leader(h,view)
        dropping=p.config['fresh'] and h in (5,9,13,17) and view==0
        if me==who and sum(r[0]==view for r in rows.values())>=QUORUM:
            if not (dropping and h in (5,13)):
                existing=validate_state(offer.read_bytes()) if offer.exists() else None
                if not existing or existing[0]!=view:
                    value=inherited(rows,view) or client(p.config,me,h,db,bus,view)
                    p.atomic(offer,json.dumps([view,view,value.hex()]).encode())
        # Two test rounds lose the primary after delivery to only four seats.
        if local[1]<view and not (dropping and h in (9,17) and me//4!=who//4):
            wire=(offer.read_bytes() if offer.exists() else None) if me==who else p.fetch(who,h,'offer')
            if wire:
                current,ballot,value=validate_state(wire)
                if current==ballot==view and preview(bytes.fromhex(value),db,h,p.config.get("instant")):
                    if me==who or not dropping or h in (9,17):
                        validated.add(value)
                        local=[view,view,value]
                        p.atomic(state,json.dumps(local).encode())
        time.sleep(.024)
    raise TimeoutError('no authorized proposal quorum')
