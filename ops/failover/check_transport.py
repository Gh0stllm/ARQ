"""All-to-all challenge on the intended transport addresses, without validator keys."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import socket
import ssl
import sys
import time
from ingress import receive_payload, send_payload
from peer import readn

DOMAIN=b'ARQ_TRANSPORT_CHECK_V1'


def run(seat,start,home):
    conf=json.loads((home/'peers.json').read_text())
    fp=conf['pins']
    targets=conf['endpoints']
    if not 0<=seat<12 or len(set(fp))!=12 or len(fp)!=12 or len(targets)!=12:
        raise ValueError('unexpected peer set')
    creds=Path(os.environ['CREDENTIALS_DIRECTORY'])
    crt=creds/'cert'
    if hashlib.sha256(ssl.PEM_cert_to_DER_cert(crt.read_text())).hexdigest()!=fp[seat]:
        raise ValueError('wrong local pin')
    def context(role):
        ctx=ssl.SSLContext(role)
        ctx.minimum_version=ssl.TLSVersion.TLSv1_3
        ctx.check_hostname=False
        ctx.verify_mode=ssl.CERT_REQUIRED
        ctx.load_verify_locations(home/'trust.pem')
        ctx.load_cert_chain(crt,creds/'key')
        return ctx
    client,server=map(context,(ssl.PROTOCOL_TLS_CLIENT,ssl.PROTOCOL_TLS_SERVER))
    def identify(conn):
        return fp.index(hashlib.sha256(conn.getpeercert(binary_form=True)).hexdigest())
    def challenge(i):
        size=1048576 if i==(seat+4)%12 else 2048
        data=DOMAIN+bytes([seat,i])+os.urandom(32)+bytes(size)
        then=time.monotonic()
        with socket.create_connection(tuple(targets[i]),timeout=6) as s,client.wrap_socket(s) as conn:
            if identify(conn)!=i:
                raise ValueError('wrong peer')
            send_payload(conn,'body',data)
            if readn(conn,32)!=hashlib.sha3_256(data).digest():
                raise ValueError('challenge failed')
        return round((time.monotonic()-then)*1000)
    def answer(s):
        s.settimeout(6)
        with s,server.wrap_socket(s,server_side=True) as conn:
            peer=identify(conn)
            if peer==seat:
                raise ValueError('self')
            data=receive_payload(conn,'body',readn)
            if not data or not data.startswith(DOMAIN+bytes([peer,seat])):
                raise ValueError('challenge scope')
            conn.sendall(hashlib.sha3_256(data).digest())
            return peer
    others=set(range(12))-{seat}
    with socket.socket() as listener,concurrent.futures.ThreadPoolExecutor(24) as pool:
        listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        listener.bind(tuple(targets[seat]))
        listener.listen(32)
        listener.settimeout(10)
        if start<time.time():
            raise ValueError('late startup')
        time.sleep(max(0,start-time.time()))
        sends=[pool.submit(challenge,i) for i in sorted(others)]
        reads=[pool.submit(answer,listener.accept()[0]) for _ in others]
        if {r.result() for r in reads}!=others:
            raise ValueError('wrong peer set')
        print(json.dumps(dict(seat=seat,peers=11,max_ms=max(f.result() for f in sends),voting=False)))


if __name__=='__main__':
    run(int(sys.argv[1]),int(sys.argv[2]),Path(sys.argv[3]))
