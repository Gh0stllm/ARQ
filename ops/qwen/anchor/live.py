"""Native payment commitments. The spool contains empty files named by digest."""
import json
import os
from pathlib import Path
import re
from itertools import islice

import merkle

FIRST = 61160
QUEUE = Path('/var/lib/arq-qwen-receipts')
PREFIX = b'ARQ_QWEN_PAY_1'
PAY = b'ARQ_TRANSFER_BATCH_V1'
LIMIT = 32
EXTRA = len(PREFIX)+41
HASH = re.compile('[a-f0-9]{64}')


def enqueue(root):
    if not HASH.fullmatch(root) or not int(root,16):
        raise ValueError('invalid certificate digest')
    try:
        fd=os.open(QUEUE/root,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
        os.close(fd)
    except FileExistsError:
        pass
    fd=os.open(QUEUE,os.O_DIRECTORY|os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def select(state,height,payments):
    if (height<FIRST or len(payments)+EXTRA>60000 or not payments.startswith(PAY)
            or not (state/'qwen-enabled').exists()):
        return payments,[]
    roots=[]
    with os.scandir(QUEUE) as listing:
        for entry in islice(listing,128):
            name=entry.name
            if HASH.fullmatch(name) and int(name,16) and entry.is_file(follow_symlinks=False):
                # A process may have died after commit but before acknowledging.
                if (state/'qwen-included'/name).exists():
                    (QUEUE/name).unlink(missing_ok=True)
                    continue
                roots.append(name)
                if len(roots)==LIMIT:
                    break
    if not roots:
        return payments,[]
    roots.sort()
    payload,_=merkle.tree([bytes.fromhex(r) for r in roots])
    return PREFIX+payload+bytes(payments),roots


def unpack(data,height):
    if not data.startswith(PREFIX):
        return data,None
    header=data[len(PREFIX):EXTRA]
    payments=data[EXTRA:]
    n=int.from_bytes(header[5:9],'little')
    if (height<FIRST or len(data)>60000 or not payments.startswith(PAY) or len(header)!=41
            or not header.startswith(merkle.TAG) or not 1<=n<=merkle.LIMIT or not any(header[9:])):
        raise ValueError('invalid Qwen commitment')
    return payments,dict(count=n,root=header[9:].hex())


def paths(folder,header):
    raw=(folder/'qwen.json').read_bytes()
    if len(raw)>LIMIT*70:
        raise ValueError('oversized sidecar')
    names=json.loads(raw)
    if (not isinstance(names,list) or not 1<=len(names)<=LIMIT or
            any(not isinstance(n,str) or not HASH.fullmatch(n) for n in names)):
        raise ValueError('bad receipt list')
    payload,levels=merkle.tree([bytes.fromhex(name) for name in names])
    if len(names)!=header['count'] or payload[9:].hex()!=header['root']:
        raise ValueError('commitment mismatch')
    return {name:dict(index=i,siblings=[v.hex() for v in merkle.path(levels,i)])
            for i,name in enumerate(names)}


def acknowledge(state,folder):
    # Called only for a fully committed round. Never read queue file contents.
    if not (folder/'qwen.json').exists():
        return
    _,header=unpack((folder/'candidate.tx').read_bytes(),int(folder.name))
    included=state/'qwen-included'
    included.mkdir(mode=0o700,exist_ok=True)
    for name in paths(folder,header):
        (included/name).touch(mode=0o600,exist_ok=True)
        (QUEUE/name).unlink(missing_ok=True)
