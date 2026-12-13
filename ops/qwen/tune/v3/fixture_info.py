"""Export the disposable public verification inputs only, never its keys for signing."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

def public_inputs(work):
    net = work/'net'
    meta = json.loads((net/'fixture.json').read_text())
    if meta['chain'] == '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f':
        raise ValueError('disposable ledger required')
    roster = (work/'bin/arq-local-validator/src/mainnet/category5-roster.bin').read_bytes()
    with tempfile.TemporaryDirectory() as tmp:
        policy = Path(tmp)/'public'
        subprocess.run([work/'target/release/arq-wallet','export-policy',net/'sender.arqkey',policy],
                       check=True,stdout=subprocess.DEVNULL)
        public = policy.read_bytes()
    if (len(public)!=1953 or public[0]!=1 or len(roster)!=10624 or
        hashlib.sha3_256(b'ARQ_ACCOUNT_V1'+public).hexdigest()!=meta['sender'] or
        hashlib.sha3_256(b'ARQ_CAT5_ROSTER_V1'+bytes.fromhex(meta['chain'])+roster).hexdigest()!=meta['roster']):
        raise ValueError('trial public data mismatch')
    return dict(chain=meta['chain'],receiver=meta['receiver'],roster=roster.hex(),sender_key=public[1:].hex())

if __name__=='__main__':
    print(json.dumps(public_inputs(Path(sys.argv[1]))))
