"""AHP8 replay-only Helix Seal. No live chain client, keys or broadcast path."""
from pathlib import Path
from core import check,prove
import hashlib,struct,time,os,json
FIRST,LAST=95515,105114
PIN='a93804b7418e156c1e294913f4a932b1c640a19a80844324cb046ae1365693e2'
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
ROSTER='8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'
COMMITTEE='ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101'
H=lambda b:hashlib.sha3_512(b).digest()
U=lambda x:struct.pack('<Q',x)
def tree(leaves):
 check(len(leaves)>0)
 while len(leaves)>1:
    leaves=[H(b'\x01'+leaves[i]+leaves[i+1]) if i+1<len(leaves) else H(b'\x02'+leaves[i]) for i in range(0,len(leaves),2)]
 return leaves[0]
def wire(obj):return json.dumps(obj,sort_keys=True,separators=(',',':')).encode()
def seal(header):return H(b'ARQ_HELIX_SEAL_V8_REGTEST\0'+wire(header))
def payload(header):return b'HLX8'+seal(header)
def build(o,proof):
 # The native audit is a separate prerequisite. Only this known window is allowed.
 check('native verified 165572 transitions' in (o/'native.log').read_text())
 check((o/'legacy.log').read_text().strip()=='legacy precommits 79747')
 full=hashlib.sha256();roots=[];last=None;leaves=[];votes=0;prev=bytes(64);times=[];hashes=[]
 for n in range(FIRST,LAST+1):
    start=time.perf_counter_ns()
    a=(o/'archives'/f'{n}.commit').read_bytes();full.update(a)
    p=39+struct.unpack_from('<I',a,35)[0]
    k=a[p];p+=3312*k+2
    m=a[p:p+202];count=a[p-1]
    check(8<=count<=12 and 8<=k<=12 and len(a)==p+count*34622)
    check(m[17:49].hex()==CHAIN and m[49:81].hex()==ROSTER)
    check(m[81:89]==U(n) and (last is None or last==m[97:129]))
    if not leaves:first=n;parent=m[97:129]
    last=m[161:193]
    # Bind the exact ordered historical bytes, including both signature sets.
    leaf=H(b'\0'+U(n)+U(len(a))+a)
    hashes.append(leaf);leaves.append(leaf);votes+=count
    if len(leaves)==720 or n==LAST:
        header=dict(version=8,network='regtest',chain=CHAIN,roster=ROSTER,committee=COMMITTEE,previous=prev.hex(),first=first,last=n,parent=parent.hex(),state=last.hex(),merkle=tree(leaves).hex(),pairs=votes,partial=len(leaves)!=720,genome_proof=H(proof).hex() if n==LAST else None)
        roots.append(header);prev=seal(header);leaves=[];votes=0
    times.append((time.perf_counter_ns()-start)/1e6)
 check(full.hexdigest()==PIN and len(roots)==14 and sum(x['pairs'] for x in roots)==77986)
 return roots,hashes,dict(total_ms=sum(times),p99_ms=sorted(times)[9503],max_ms=max(times))
def certified(seats):
 return len(seats)==len(set(seats)) and len(seats)>=8 and all(type(n)==int and 0<=n<12 for n in seats)
class Guard:
 # Single writer. Corruption-detection checksum is not rollback protection.
 def __init__(self,file,headers,leaves,create=False):
    self.file=Path(file);self.headers=headers;self.leaves=leaves
    if create:
        check(not self.file.exists())
        self.saved=[];self.freeze=None;self.save()
    else:
        d=json.loads(self.file.read_bytes())
        blob=d['body'];check(H(wire(blob)).hex()==d['sum'])
        self.saved=blob['saved'];self.freeze=blob['freeze']
        check(len(self.saved)<=len(headers))
        for i,a in enumerate(self.saved):
            check(a['id']==seal(headers[i]).hex() and a['height']==headers[i]['last'])
            check(headers[i]['previous']==(self.saved[i-1]['id'] if i else bytes(64).hex()))
 @property
 def floor(self):return self.saved[-1]['height'] if self.saved else FIRST-1
 def save(self):
    body=dict(saved=self.saved,freeze=self.freeze)
    path=self.file.with_suffix('.tmp')
    with path.open('wb') as f:
        f.write(wire(dict(body=body,sum=H(wire(body)).hex())));f.flush();os.fsync(f.fileno())
    path.replace(self.file)
    fd=os.open(self.file.parent,os.O_RDONLY)
    try:os.fsync(fd)
    finally:os.close(fd)
 def stop(self,reason):
    self.freeze=reason;self.save();return reason
 def candidate(self,height,leaf,signers):
    # Test-only post-certification hook. Masks model compromised signers.
    if not certified(signers) or not FIRST<=height<=LAST:return 'invalid'
    if self.leaves[height-FIRST]==leaf:return 'same'
    if height<=self.floor:return 'sealed-conflict'
    if self.freeze:return self.freeze
    return self.stop('unsealed-equivocation')
 def update(self,r,block=None):
    if self.freeze:return self.freeze
    if r is None:return 'bitcoin-unavailable'
    check(r('getblockchaininfo')['chain']=='regtest')
    tip=r('getbestblockhash')
    work=int(r('getblockheader',tip)['chainwork'],16)
    for t in r('getchaintips'):
        if t['status']=='valid-fork' and int(r('getblockheader',t['hash'])['chainwork'],16)>=work:
            return 'work-tie'
    for a in self.saved:
        if int(r('getblockheader',a['block'])['confirmations'])<6:
            return self.stop('deep-reorg')
        actual,_=prove(r,a['block'],bytes.fromhex('484c5838'+a['id']))
        check(a['tx']==actual)
    if not block or len(self.saved)==len(self.headers):return 'watching'
    header=self.headers[len(self.saved)]
    check(header['first']==self.floor+1)
    check(header['previous']==(self.saved[-1]['id'] if self.saved else bytes(64).hex()))
    info=r('getblock',block,2)
    if info['confirmations']<1:return 'orphan'
    expected=payload(header)
    op=(bytes([106,len(expected)])+expected).hex()
    if len(info['tx'])!=2 or len(info['tx'][1]['vout'])!=2 or info['tx'][1]['vout'][1]['scriptPubKey']['hex']!=op:return 'unmatched'
    tx,_=prove(r,block,expected)
    if info['confirmations']<6:return 'pending'
    if tip!=r('getbestblockhash'):return 'retry'
    self.saved.append(dict(height=header['last'],id=seal(header).hex(),block=block,tx=tx))
    self.save();return 'sealed'
