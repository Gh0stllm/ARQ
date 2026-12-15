"""Import verified Robinhood deposits and publish only ARQ receipt references."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time

incoming = Path('/var/lib/arq-inbound/jobs')
published = Path('/var/lib/arq-credits')
state = Path('/var/lib/arq-chain')
box = '0xda369b5a2109441e9d74d9e909c65d0a661ee609'
finality = Path('/opt/arq-chain/bridge/finality')


def publish(path, data):
    tmp = path.with_suffix('.next')
    tmp.write_text(json.dumps(data))
    tmp.replace(path)


instant_box = '0x832702ba2a6f584dd1fbb8c6659b766fb192a348'


def reference(escrow, recipient, amount, digest):
    receiver = bytes.fromhex(recipient)
    n = int(amount)
    if len(receiver)!=32 or not any(receiver) or len(digest)!=32 or not 0<n<2**128:
        raise ValueError('Invalid deposit')
    if escrow == instant_box:
        if receiver.startswith(b'ARQ-EVM-0001'):
            owner = receiver[12:]
            if (not any(owner) or owner == bytes.fromhex(instant_box[2:]) or
                    (owner[:19] == bytes.fromhex('41525101'+'00'*15) and owner[19] >= 0xfc)):
                raise ValueError('Reserved EVM receiver')
        if n > 10**14:
            raise ValueError('Unsupported instant deposit')
        prefix = b'\x03'+bytes.fromhex(instant_box[2:])
    elif escrow == box:
        prefix = b'\x02'
    else:
        raise ValueError('Unknown escrow')
    return b'ARQ_GH0ST_DEPOSIT_V1'+prefix+receiver+n.to_bytes(16,'little')+digest


def process(path, *, existing_only=False, instant=False):
    escrow = instant_box if instant else box
    if not re.fullmatch('[a-f0-9]{64}', path.stem) or path.is_symlink() or path.stat().st_size > 33554432:
        raise ValueError('Unexpected proof file')
    output = published / (path.stem + ".json")
    if output.exists():
        return
    job = json.loads(path.read_bytes())
    tx = job['hash']
    if not re.fullmatch('0x[a-f0-9]{64}', tx):
        raise ValueError('Invalid transaction hash')
    proof = json.dumps(job['bundle'], separators=(',', ':')).encode()
    digest = hashlib.sha3_256(proof).digest()
    with tempfile.NamedTemporaryFile() as tmp:
        tmp.write(proof)
        tmp.flush()
        deposit_id, recipient, amount = subprocess.check_output(
            [finality/'node', finality/'admit.mjs', tmp.name, digest.hex(), escrow] + (['--instant'] if instant else []),
            text=True, timeout=40).split()
        if deposit_id != path.stem:
            raise ValueError('Unexpected deposit identifier')
        wire = reference(escrow, recipient, amount, digest)
        expected = hashlib.sha3_256(wire).hexdigest()
        receipt = state/'receipts'/expected
        if not receipt.is_file():
            if existing_only:
                raise ValueError("Expected a previously committed receipt")
            subprocess.run(['/usr/bin/python3','-B','/opt/arq-chain/stage-deposit.py',tmp.name,
                            *(['--instant', escrow] if instant else ['--fast']),recipient,amount],check=True,timeout=130)
        result = json.loads(receipt.read_bytes())
        if result['tx'] != expected or result['success'] != 'true':
            raise ValueError('ARQ admission pending')
        publish(output, dict(deposit_id=deposit_id, source=tx, recipient=recipient, units=amount,
                             tx=expected, escrow=escrow, height=int(result['height']), proof=digest.hex()))


def run(args):
    global incoming, published
    instant = args[:1]==['--instant']
    if instant:
        incoming = Path('/var/lib/arq-instant-inbound/jobs')
        published = Path('/var/lib/arq-instant-credits')
        args = args[1:]
    if args:
        if len(args)!=2 or args[0]!='--reconcile':
            raise ValueError('Use [--instant] --reconcile JOB')
        process(Path(args[1]),existing_only=True,instant=instant)
        return
    last = 0
    while True:
        for path in incoming.glob('*.json'):
            try:
                process(path,instant=instant)
            except Exception as exc:
                print('Deposit pending',path.stem,type(exc).__name__,flush=True)
        if time.monotonic()-last>3:
            publish(published/'status.json',dict(at=int(time.time()*1000),active=True,
                                                escrow=instant_box if instant else box))
            last=time.monotonic()
        time.sleep(.3)


if __name__ == '__main__':
    import sys
    run(sys.argv[1:])
