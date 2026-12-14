"""Read post-commit votes outside the consensus loop. Only signed statements count."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256, sha3_256
from pathlib import Path
import json
import os
import socket
import ssl
import struct
import subprocess
import time

from proof_archive import profile, proof_part, unpack, VOTE_SIZE

VIEW = Path('/var/lib/arq-public/view')
OUT = Path('/run/arq-participation')
RELEASE = Path('/etc/arq-epoch12/release.json')
BIN = Path('/opt/arq-epoch12')
CHAIN = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
WINDOW = 32


def require(valid):
    if not valid:
        raise ValueError('inconsistent vote evidence')


def verify(statement, votes):
    result = subprocess.run([BIN/'ai-certificate', 'successor', BIN/'category.bin', str(len(votes))],
                            input=statement+b''.join(votes.values()), timeout=2,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return result.returncode == 0


def observe(row, parent, cert, fetch, check=verify):
    height = row['height']
    total, quorum, roster, anchor = profile(height)
    require((total, quorum) == (12, 8) and row['chain'] == CHAIN and
            row['roster'] == roster and row['quorum'] == quorum and
            row['validator_count'] == total and row['success'] is True and
            row['archive_sha256'] == sha256(cert).hexdigest() and
            (not anchor or parent == anchor))
    body, included = unpack(cert, height)
    require(sorted(included) == row['seats'])
    statement = (bytes.fromhex(CHAIN + roster) + struct.pack('<Q', height) + cert[27:35]
                 + bytes.fromhex(parent) + sha3_256(body).digest() + bytes.fromhex(row['root'])
                 + struct.pack('<QB', int(row['fee']), 1))
    require(len(statement) == 185 and check(statement, included))
    missing = sorted(set(range(total))-included.keys())
    observed = dict(included)
    for seat, data in fetch(height, missing):
        if (seat not in missing or seat in observed or not data or len(data) != VOTE_SIZE
                or data[202] != seat or data[17:202] != statement):
            continue
        # Isolate bad replies so one peer cannot suppress another's verified vote.
        if check(statement, {**included, seat:data}):
            observed[seat] = data
    return dict(height=height, root=row['root'], archive_sha256=row['archive_sha256'],
                certificate=sorted(included), voted=sorted(observed)), observed


def read_exact(sock, size):
    data = bytearray()
    while len(data) < size:
        part = sock.recv(size-len(data))
        if not part:
            raise EOFError()
        data.extend(part)
    return bytes(data)


class Reader:
    """Outgoing only. Peer request 2 reads one public Category 5 signature."""
    def __init__(self):
        self.cfg = json.loads(RELEASE.read_bytes())
        require(self.cfg['chain'] == CHAIN and self.cfg['voting_threshold'] == 8 and
                len(set(self.cfg['pins'])) == len(self.cfg['endpoints']) == 12)
        self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.ctx.minimum_version = ssl.TLSVersion.TLSv1_3
        self.ctx.check_hostname = False
        self.ctx.verify_mode = ssl.CERT_REQUIRED
        self.ctx.load_verify_locations(str(BIN/'trust.pem'))
        self.ctx.load_cert_chain('/var/lib/arq-epoch12/seat-0/peer.pem',
                                 Path(os.environ['CREDENTIALS_DIRECTORY'])/'transport.key')

    def get(self, height, seat):
        if not 1 <= seat < 12:
            return None
        try:
            with socket.create_connection(tuple(self.cfg['endpoints'][seat]), timeout=.6) as s:
                with self.ctx.wrap_socket(s) as conn:
                    require(sha256(conn.getpeercert(binary_form=True)).hexdigest() == self.cfg['pins'][seat])
                    conn.sendall(struct.pack('!QB', height, 2))
                    # Votes are smaller than the transport compression threshold.
                    require(struct.unpack('!BII', read_exact(conn, 9)) == (0, VOTE_SIZE, VOTE_SIZE))
                    return read_exact(conn, VOTE_SIZE)
        except (OSError, EOFError, ValueError):
            return None

    def fetch(self, height, seats):
        with ThreadPoolExecutor(4) as pool:
            return list(zip(seats, pool.map(lambda i:self.get(height, i), seats)))


def put(path, data):
    tmp = path.with_suffix('.new')
    tmp.write_bytes(data)
    tmp.replace(path)


def collect(reader, h, history):
    row = json.loads((VIEW/'blocks'/f'{h}.json').read_bytes())
    require(row['height'] == h)
    parent = json.loads((VIEW/'blocks'/f'{h-1}.json').read_bytes())['root']
    cert = proof_part(VIEW, row, 'certificate.bin')
    item, signatures = observe(row, parent, cert, reader.fetch)
    for seat, data in signatures.items():
        if seat not in item['certificate']:
            put(OUT/f'{h}-{seat}.vote', data)
    history[h] = item
    for k in list(history):
        if k <= h-WINDOW:
            del history[k]
    put(OUT/'latest.json', json.dumps(dict(chain=CHAIN, blocks=[history[k] for k in
        sorted(history, reverse=True)]), separators=(',', ':')).encode())
    for path in OUT.glob('*.vote'):
        if int(path.name.split('-')[0]) <= h-WINDOW:
            path.unlink(missing_ok=True)
    return item


def main():
    reader = Reader()
    history = {}
    attempts = 0
    while True:
        try:
            height = json.loads((VIEW/'head.json').read_bytes())['height']
            if height not in history:
                attempts = 0
            if attempts < 2:
                item = collect(reader, height, history)
                attempts = 2 if len(item['voted']) == 12 else attempts+1
                print(height, 'verified', len(item['voted']), 'included', len(item['certificate']), flush=True)
            time.sleep(.25)
        except (OSError, KeyError, ValueError, RuntimeError, subprocess.SubprocessError) as err:
            print('observation deferred', type(err).__name__, flush=True)
            time.sleep(1)


if __name__ == '__main__':
    main()
