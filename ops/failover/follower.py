"""Follow finalized mainnet state without joining consensus or loading a signer."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.error
import urllib.request

CHAIN = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
BASE = 'https://vmi3773799.contaboserver.net/v1/blocks/'
LIMIT = 36_000_041 + 4 * (3312 + 34622)
HERE = Path(__file__).resolve().parent
DB = Path('val-0/db')
BLOCKS = DB.parent / 'blocks'
KEEP = 720

def atomic(path, data):
    temp = path.with_name(path.name + '.tmp')
    with temp.open('wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    temp.replace(path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def status():
    line = subprocess.check_output([HERE/'arq-node', 'status', DB], text=True, timeout=20)
    state = dict(item.split('=', 1) for item in line.split())
    if state['chain'] != CHAIN:
        raise ValueError('wrong chain')
    return int(state['height']), state['root']

def initialize():
    anchor = json.loads((HERE/'anchor.json').read_text())
    snapshot = (HERE/'snapshot').read_bytes()
    if hashlib.sha256(snapshot).hexdigest() != anchor['sha256']:
        raise ValueError('anchor digest')
    if not Path('public').exists():
        Path('public').symlink_to(HERE/'public')
    if Path('public').resolve() != HERE/'public':
        raise ValueError('wrong policies')
    if not DB.exists():
        DB.mkdir(parents=True)
        atomic(DB/'snapshot', snapshot)
    height, root = status()
    if height < anchor['height'] or (height == anchor['height'] and root != anchor['root']):
        raise ValueError('anchor mismatch')
    return height, root

def fetch(height):
    url = BASE + str(height) + '/finality/certificate.bin'
    with urllib.request.urlopen(url, timeout=8) as res:
        if res.status != 200 or res.geturl() != url:
            raise ValueError('unexpected response')
        record = res.read(LIMIT+1)
    if not 41 <= len(record) <= LIMIT or record[:19] != b'ARQ_LOCAL_COMMIT_V2' or int.from_bytes(record[19:27], 'little') != height:
        raise ValueError('bad framing or height')
    return record

def pack(height):
    # The Rust validator writes the certificate before committing its snapshot.
    # Only compress a completed height, never an uncommitted candidate.
    raw = BLOCKS/str(height)
    if raw.exists():
        data = raw.read_bytes()
        packed = subprocess.check_output(['zstd','-q','-3','-c'], input=data, timeout=10)
        if subprocess.check_output(['zstd','-q','-d','-c'],input=packed,timeout=10) != data:
            raise ValueError('archive round trip')
        atomic(raw.with_suffix('.zst'), packed)
        raw.unlink()
    (BLOCKS/f'{height-KEEP}.zst').unlink(missing_ok=True)

def follow(limit=0):
    with open('observer.lock','a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        height, root = initialize()
        pack(height)
        print('observer starting',height,root,flush=True)
        count = 0
        while not limit or count < limit:
            next_height = height+1
            try:
                record = fetch(next_height)
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                if getattr(e, 'code', None) != 404:
                    print('retry',next_height,type(e).__name__,flush=True)
                    time.sleep(3)
                time.sleep(1.25)
                continue
            atomic(Path('incoming'),record)
            start = time.monotonic()
            subprocess.run([HERE/'arq-local-validator','replay','.','0','incoming'],
                           check=True,timeout=60,stdout=subprocess.DEVNULL)
            height,root = status()
            if height != next_height:
                raise ValueError('unexpected state advance')
            pack(height)
            Path('incoming').unlink()
            print(json.dumps(dict(height=height,root=root,replay_ms=round((time.monotonic()-start)*1000))),flush=True)
            count += 1
            time.sleep(.12)

if __name__ == '__main__':
    if Path.cwd() == HERE or any(Path(k).exists() for k in ('val-0/signer','val-0/vote.arqkey','genesis')):
        sys.exit('use a separate non-signing directory')
    follow(int(sys.argv[1]) if len(sys.argv)==2 else 0)
