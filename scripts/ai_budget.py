"""ARQ native AI sponsor. Reserve before signing and count unresolved spends indefinitely."""
import sqlite3,time
from contextlib import closing

WINDOW=86400
CAP=100*10**9
def quote(prompt,limit,*,fast=False):
    if (type(prompt) is not list or not 1<=len(prompt)<=12 or
        any(type(i) is not int or not 0<=i<50257 for i in prompt) or
        type(limit) is not int or not 1<=limit<=(200 if fast else 100)):
        raise ValueError('Invalid token IDs or output length')
    return 100000+80000*(len(prompt)-1)+110000*limit

class Budget:
    def __init__(self,path):
        self.path=path
        with closing(sqlite3.connect(path)) as db:
            db.execute('CREATE TABLE IF NOT EXISTS reservations (request TEXT PRIMARY KEY, fee INTEGER NOT NULL, reserved REAL NOT NULL, confirmed REAL)')
    def reserve(self,key,prompt,limit,*,fast=False):
        fee=quote(prompt,limit,fast=fast)
        with closing(sqlite3.connect(self.path,timeout=15)) as db,db:
            db.execute('BEGIN IMMEDIATE')
            now=time.time()
            spent=db.execute('SELECT coalesce(sum(fee),0) FROM reservations WHERE confirmed IS NULL OR confirmed>?',(now-WINDOW,)).fetchone()[0]
            if spent+fee>CAP:raise ValueError('Rolling sponsor budget exhausted')
            db.execute('INSERT INTO reservations VALUES(?,?,?,NULL)',(key,fee,now))
        return fee
    def confirm(self,key):
        with closing(sqlite3.connect(self.path,timeout=15)) as db,db:
            db.execute('BEGIN IMMEDIATE')
            updated=db.execute('UPDATE reservations SET confirmed=? WHERE request=? AND confirmed IS NULL',(time.time(),key))
            if updated.rowcount!=1:raise ValueError('No unique pending reservation')
