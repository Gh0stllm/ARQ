"""Offline checker for this two-transaction regtest evidence format only."""
import sys
from helix import *
from core import h
def sha256d(a):return h(h(a))
def verify(report):
 check(report['sha256']==PIN and report['chain']=='regtest')
 records=report['records'];check(len(records)==14)
 prev=bytes(64);height=FIRST;state=None
 for item in records:
    a=item['header'];raw=bytes.fromhex(item['raw']);path=bytes.fromhex(item['proof'])
    check(a['chain']==CHAIN and a['network']=='regtest' and a['committee']==COMMITTEE and a['roster']==ROSTER)
    check(a['first']==height and a['last']==min(height+719,LAST))
    check(a['previous']==prev.hex() and (state is None or state==a['parent']))
    prev=seal(a);state=a['state'];height=a['last']+1
    check(item['seal']==prev.hex() and raw[4:7]==b'\0\1\1' and raw[-7:]==bytes.fromhex('01015100000000'))
    check(raw[92:-7]==bytes(8)+b'\x46\x6a\x44'+payload(a))
    tid=sha256d(raw[:4]+raw[6:-7]+raw[-4:])
    check(item['txid']==tid[::-1].hex())
    check(len(path)==151 and path[80:85]==bytes.fromhex('0200000002') and path[117:]==tid+b'\1\5')
    check(sha256d(path[85:149])==path[36:68])
    bh=sha256d(path[:80])
    check(bh[::-1].hex()==item['bitcoin'] and path[72:76].hex()=='ffff7f20')
    check(int.from_bytes(bh,'little')<=0x7fffff<<232)
 check(height==LAST+1)
if __name__=='__main__':
 report=json.loads(Path(sys.argv[1]).read_text())
 verify(report)
 print('14 linked payloads, txids, Merkle paths and regtest header targets verified')
