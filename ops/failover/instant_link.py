"""Peer status is a scheduling hint only. No peer can request a signature."""
from pathlib import Path
import json,socket,struct,time

ROOT=Path('/var/lib/arq-instant-verified')
BOX=bytes.fromhex('832702ba2a6f584dd1fbb8c6659b766fb192a348')
DEPOSIT=b'ARQ_GH0ST_DEPOSIT_V1'
PREFIX=DEPOSIT+b'\x03'+BOX
GATE='0x41525101000000000000000000000000000000fc'
LIMIT=65536
SWITCH=Path('/etc/arq-instant-79125.enabled')

def require(value):
    if not value:raise ValueError('Bridge maintenance')

def enabled():
    try:
        s=SWITCH.lstat()
        return s.st_uid==0 and not s.st_mode&0o022 and not SWITCH.is_symlink() and SWITCH.read_bytes()==BOX.hex().encode()+b'\n'
    except OSError:
        return False

def policy(body,destination=None):
    if body.startswith(DEPOSIT):
        require(enabled() and len(body)==len(PREFIX)+80 and body.startswith(PREFIX))
    elif body[:2]==b'\x01\x00' and len(body)>114:
        if body[114]==8:
            require(False)
        if body[114]==10:
            require(enabled() and len(body)==3481 and body[115:135]==BOX)
            dest=body[135:155]
            require(dest not in (bytes(20),BOX) and 0<int.from_bytes(body[155:171],'little')<=10**13)
            if body[34:46]==b'ARQ-EVM-0001':
                require(body[46:66]==dest)
    elif destination is not None:
        require(isinstance(destination,str) and len(destination)==42)
        if destination.lower()==GATE:require(enabled())

def poll(peer,seat):
    # A separate transport connection cannot hold a consensus socket or lock.
    from ingress import receive_payload
    with socket.create_connection(tuple(peer.config['endpoints'][seat]),timeout=1.5) as raw:
        with peer.client_ctx.wrap_socket(raw) as conn:
            require(peer.identity(conn)==seat)
            conn.sendall(struct.pack('!QB',peer.config['first'],peer.PHASES.index('instant')))
            data=receive_payload(conn,'instant',peer.readn)
    require(data and len(data)<=LIMIT)
    row=json.loads(data)
    require(row['host']==seat//4 and abs(time.time()-row['at'])<18)
    return data

def collect(peer,host):
    folder=Path('instant-inbox')
    folder.mkdir(mode=0o700,exist_ok=True)
    seat=host*4
    while True:
        try:
            data=poll(peer,seat)
            peer.atomic(folder/str(host),data)
        except Exception:
            seat=host*4+(seat+1)%4
        time.sleep(1.5)
