"""Local reservation ledger for the opt-in public Qwen sponsor. No wallet access."""
from contextlib import closing
import time
import sqlite3
import hashlib
import struct

CAP=1_000*10**9
WINDOW=86_400
MODEL=bytes.fromhex('b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897')
CONSENT='publish-this-prompt-and-output-v1'

def public_call(tokens,consent,limit=120):
    if consent!=CONSENT:
        raise ValueError('explicit publication consent required')
    if type(tokens) is not list or not 1<=len(tokens)<=80 or any(
        type(t) is not int or not 0<=t<151936 for t in tokens
    ) or type(limit) is not int or not 1<=limit<=120:
        raise ValueError('invalid Qwen prompt or output length')
    args=b'ARQ_QWEN_OPEN_1'+bytes([limit,len(tokens)])+struct.pack('<%dI'%len(tokens),*tokens)
    return args,100000+80000*len(tokens)+110000*limit

class Budget:
    def __init__(self,path):
        self.path=path
        with closing(sqlite3.connect(path)) as db:
            db.execute('CREATE TABLE IF NOT EXISTS qwen_spend (id BLOB PRIMARY KEY NOT NULL, digest BLOB NOT NULL, fee INTEGER CHECK(fee>0) NOT NULL, reserved INTEGER NOT NULL, confirmed INTEGER)')
    def reserve(self,request,tokens,consent,limit=120):
        if type(request) is not bytes or len(request)!=32:
            raise ValueError('expected unique 32 byte request ID')
        args,fee=public_call(tokens,consent,limit)
        with closing(sqlite3.connect(self.path,timeout=3)) as db,db:
            db.execute('BEGIN IMMEDIATE')
            now=int(time.time())
            spent=db.execute('SELECT coalesce(sum(fee),0) FROM qwen_spend WHERE confirmed IS NULL OR confirmed>=?',(now-WINDOW,)).fetchone()[0]
            if spent+fee>CAP:
                raise ValueError('Qwen rolling fee limit')
            db.execute('INSERT INTO qwen_spend VALUES (?,?,?,?,NULL)',(request,hashlib.sha3_256(MODEL+args).digest(),fee,now))
        return args,fee
    def confirm(self,request,args,fee):
        # Caller must verify the signed, committed call and fee first.
        digest=hashlib.sha3_256(MODEL+args).digest()
        with closing(sqlite3.connect(self.path,timeout=3)) as db,db:
            db.execute('BEGIN IMMEDIATE')
            result=db.execute('UPDATE qwen_spend SET confirmed=? WHERE id=? AND digest=? AND fee=? AND confirmed IS NULL',
                              (int(time.time()),request,digest,fee))
            if result.rowcount!=1:
                raise ValueError('no matching pending request')
