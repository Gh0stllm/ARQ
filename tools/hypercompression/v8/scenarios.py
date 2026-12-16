from helix import *
from core import regtest,mine,make
from tempfile import TemporaryDirectory
o=Path(os.environ['O'])
proof=(o.parent/'v7/kit/data/proof.seal3').read_bytes()
check(hashlib.sha256(proof).hexdigest()=='4bc524d628411a1f68945f8bfa6bfb5281ba8639f98dda1d1a2653258877f3cf')
forks=(o/'forks.log').read_text().strip()
check('valid dual masks 4095 4095, overlap histogram [0, 0, 0, 0, 34650,' in forks)
headers,leaves,timing=build(o,proof)
tests=[];records=[]
def expect(label,actual,expected):
 check(actual==expected,f'{label} {actual} expected {expected}')
 tests.append(label);print(label,actual,flush=True)
def rejects(label,fn):
 try:fn()
 except (ValueError,RuntimeError):return expect(label,True,True)
 raise ValueError(label)
def advance(n):
 for _ in range(n):b=mine(r)
 return b
def insert(i,data):return mine(r,[make(r,i,data)])
def fork(b,n):
 r('invalidateblock',b)
 tip=advance(n)
 r('reconsiderblock',b)
 r('preciousblock',tip)
 return tip
def restart():return Guard(file,headers,leaves)
def clone():
 f=file.with_name('clone.json');f.write_bytes(file.read_bytes())
 return Guard(f,headers,leaves)
with TemporaryDirectory() as tmp,regtest(o/'bitcoin-29.0/bin') as r:
 file=Path(tmp)/'floor.json';g=Guard(file,headers,leaves,True)
 version=r('getnetworkinfo')['subversion']
 advance(130)
 changed=leaves[:720];changed[0]=H(changed[0])
 wrong=dict(headers[0],merkle=tree(changed).hex())
 fake=insert(1,payload(wrong));advance(5)
 expect('altered history at six confirmations',g.update(r,fake),'unmatched')
 a=insert(2,payload(headers[0]))
 expect('one confirmation',g.update(r,a),'pending')
 advance(4)
 expect('five confirmations',g.update(r,a),'pending')
 fork(a,5)
 expect('equal work',g.update(r,a),'work-tie')
 advance(1)
 expect('five-deep replacement',g.update(r,a),'orphan')
 expect('no early seal',restart().floor,FIRST-1)
 for i,header in enumerate(headers):
    b=insert(i+3,payload(header));advance(5)
    tx,path=prove(r,b,payload(header))
    records.append(dict(header=header,seal=seal(header).hex(),bitcoin=b,txid=tx,proof=path,raw=r('getblock',b,2)['tx'][1]['hex']))
    expect('seal '+str(i+1),g.update(r,b),'sealed')
    g=restart();check(g.floor==header['last'])
    if i==0:
        bad=bytearray.fromhex(path);bad[88]^=1
        rejects('corrupted inclusion',lambda:check(r('verifytxoutproof',bad.hex())==[tx]))
        expect('replayed seal',g.update(r,b),'unmatched')
        expect('skipped window',g.update(r,insert(25,payload(headers[2]))),'unmatched')
        expect('wrong roster',g.update(r,insert(26,payload(dict(headers[1],roster=CHAIN)))),'unmatched')
        for k in (1,2,3,4,7,8,12):
            shadow=clone()
            result=shadow.candidate(g.floor+1,bytes(64),list(range(k)))
            expect(f'{k} rogue votes alone',result,'invalid' if k<8 else 'unsealed-equivocation')
        shadow=clone()
        expect('first honest partition',shadow.candidate(g.floor+1,leaves[720],range(8)),'same')
        expect('four double voters',shadow.candidate(g.floor+1,H(b'fork'),range(4,12)),'unsealed-equivocation')
        expect('conflict after restart',Guard(shadow.file,headers,leaves).update(r),'unsealed-equivocation')
        expect('duplicate votes',g.candidate(g.floor+1,H(b'x'),[0]*8),'invalid')
        expect('unknown seat',g.candidate(g.floor+1,H(b'x'),range(5,13)),'invalid')
        for t in range(0,7200,5):check(g.update(None)=='bitcoin-unavailable')
        expect('two-hour modeled outage floor',restart().floor,FIRST+719)
 for seats in (8,12):
    for j in range(len(leaves)):
        check(g.candidate(FIRST+j,H(leaves[j]),range(seats))=='sealed-conflict')
    expect(f'all 9600 rewrites with {seats} votes rejected',g.floor,LAST)
 shadow=clone();shadow.file.write_bytes(shadow.file.read_bytes()[:-1])
 rejects('torn persistence',lambda:Guard(shadow.file,headers,leaves))
 expect('all seals active',g.update(r),'watching')
 fork(b,7)
 expect('six-deep replacement',g.update(r),'deep-reorg')
 expect('reorg after restart',restart().update(r),'deep-reorg')
 expect('retained local floor',restart().floor,LAST)
 expect('last seal orphaned',r('getblockheader',b)['confirmations'],-1)
 expect('peer networking',r('getnetworkinfo')['networkactive'],False)
 report=dict(chain='regtest',core=version,sha256=PIN,bytes=3031816644,first=FIRST,last=LAST,blocks=len(leaves),legacy=79747,category5_pairs=sum(x['pairs'] for x in headers),forks=forks,hash_timing_ms=timing,modeled_slot_seconds=5,tests=tests,final_status=g.freeze,local_floor=g.floor,last_still_in_bitcoin=headers[-2]['last'],payload_bytes=sum(len(payload(x)) for x in headers),records=records)
 (o/'results.json').write_text(json.dumps(report,indent=2)+'\n')
 print('PASS',len(tests),timing)
