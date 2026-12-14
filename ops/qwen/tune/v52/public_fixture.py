"""Only public keys and accounts may leave the disposable fixture."""
import json
import hashlib
from pathlib import Path
import sys

def public(work):
    net=work/'net'
    d=json.loads((net/'fixture.json').read_text())
    roster=(work/'bin/arq-local-validator/src/mainnet/category5-roster.bin').read_bytes()
    pk=(net/'boot1').read_bytes()[116:2068]
    if len(pk)!=1952 or len(roster)!=10624:
        raise ValueError('invalid key layout')
    if hashlib.sha3_256(b'ARQ_ACCOUNT_V1\x01'+pk).hexdigest()!=d['sender']:
        raise ValueError('wrong sender')
    if hashlib.sha3_256(b'ARQ_CAT5_ROSTER_V1'+bytes.fromhex(d['chain'])+roster).hexdigest()!=d['roster']:
        raise ValueError('wrong roster')
    return dict(chain=d['chain'],receiver=d['receiver'],roster=roster.hex(),sender_key=pk.hex())


if __name__=='__main__':
    print(json.dumps(public(Path(sys.argv[1]))))
