"""Isolated regtest. Bitcoin Core does consensus, transaction and inclusion checks."""
import json,subprocess,tempfile,hashlib,struct,time,socket
from pathlib import Path
from contextlib import contextmanager
def check(ok,why='regtest assertion'):
 if not ok:raise ValueError(why)
def h(b):return hashlib.sha256(b).digest()
SCRIPT='0020'+h(b'\x51').hex()
DESC='raw('+SCRIPT+')'
def u(n):return struct.pack('<I',n)
def tx(parent,vout,value,payload):
 # Spend only a mature local OP_TRUE test coinbase. Witness is the redeem script.
 check(len(payload)<=75)
 op=bytes([106,len(payload)])+payload
 return (u(2)+b'\x00\x01\x01'+bytes.fromhex(parent)[::-1]+u(vout)+b'\x00'+u(0xffffffff)+b'\x02'+
    struct.pack('<Q',value-2000)+b'\x22'+bytes.fromhex(SCRIPT)+bytes(8)+bytes([len(op)])+op+b'\x01\x01\x51'+u(0)).hex()
@contextmanager
def regtest(bindir):
 with tempfile.TemporaryDirectory(prefix='helix-') as path:
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    options=['-regtest','-datadir='+path,'-rpcport='+str(port)]
    args=[bindir/'bitcoind',*options,'-disablewallet=1','-networkactive=0','-listen=0','-connect=0','-dnsseed=0','-fixedseeds=0','-discover=0','-rpcbind=127.0.0.1','-rpcallowip=127.0.0.1','-printtoconsole=0','-persistmempool=0','-server=1','-fallbackfee=0.00001']
    def call(method,*params):
        a=[bindir/'bitcoin-cli',*options,'-rpcconnect=127.0.0.1','-rpcwait','-rpcwaittimeout=8',method]
        r=subprocess.run(a+[v if isinstance(v,str) else json.dumps(v) for v in params],capture_output=True,text=True,timeout=20)
        if r.returncode:raise RuntimeError(method+' '+r.stderr[:400])
        b=r.stdout.strip()
        if b.startswith(('{','[')) or b in ('true','false'):return json.loads(b)
        return b
    p=subprocess.Popen(args,stderr=subprocess.PIPE,text=True)
    try:
        time.sleep(.4)
        if p.poll()!=None:raise RuntimeError(p.stderr.read()[:500])
        check(call('getblockchaininfo')['chain']=='regtest')
        net=call('getnetworkinfo')
        check(not net['networkactive'] and not net['connections'])
        yield call
    finally:
        if p.poll() is None:
            p.terminate()
            try:p.wait(timeout=15)
            except subprocess.TimeoutExpired:p.kill();p.wait()
def mine(r,items=()):
 return r('generateblock',DESC,list(items))['hash']
def make(r,height,payload):
 parent=r('getblock',r('getblockhash',height),2)['tx'][0]
 out=next(o for o in parent['vout'] if o['scriptPubKey']['hex']==SCRIPT)
 return tx(parent['txid'],out['n'],round(out['value']*100000000),payload)
def prove(r,block,payload):
 info=r('getblock',block,2)
 check(len(info['tx'])==2)
 t=info['tx'][1]
 check(t['vout'][1]['scriptPubKey']['hex']==(bytes([106,len(payload)])+payload).hex())
 proof=r('gettxoutproof',[t['txid']],block)
 check(r('verifytxoutproof',proof)==[t['txid']])
 return t['txid'],proof
if __name__=='__main__':
 import os
 with regtest(Path(os.environ['O'])/'bitcoin-29.0/bin') as r:
    print(r('getnetworkinfo')['subversion'])
    for i in range(101):mine(r)
    b=mine(r,[make(r,1,b'HELIX')])
    print(prove(r,b,b'HELIX')[0])
