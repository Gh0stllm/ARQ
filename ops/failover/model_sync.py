"""One-shot transfer of the three public ARQ model images over pinned mutual TLS.
No filenames, remote paths, sizes, or code are accepted from the other peer.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import os
import socket
import ssl
import sys
import time

GPT='2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1'
FILES=(
    ('gpt.bin',Path('/opt/arq-chain/models')/(GPT+'.bin'),127716426,'sha3_256',GPT),
    ('tuned.gguf',Path('/opt/arq-q20-v2/archive.gguf'),1107409472,'sha256',
     'b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'),
    ('base.gguf',Path('/opt/arq-q20/archive.gguf'),1107409472,'sha256',
     'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'))
ACK=b'VERIFIED'


def require(ok):
    if not ok:
        raise ValueError('unexpected model, frame or identity')


def check(file, size, algo, pin):
    require(file.is_file() and not file.is_symlink() and file.stat().st_size==size)
    digest=hashlib.new(algo)
    with file.open('rb') as src:
        for row in iter(lambda:src.read(1<<20),b''):
            digest.update(row)
    require(digest.hexdigest()==pin)


def connect(seat, home, dest):
    config=json.loads((home/'peers.json').read_text())
    pins=config['pins']
    require(len(set(pins))==len(pins)==12 and seat in (0,4,8))
    address=tuple(config['endpoints'][0])
    creds=Path(os.environ['CREDENTIALS_DIRECTORY'])
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT if seat else ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version=ssl.TLSVersion.TLSv1_3
    ctx.check_hostname=False
    ctx.verify_mode=ssl.CERT_REQUIRED
    ctx.load_verify_locations(home/'trust.pem')
    ctx.load_cert_chain(creds/'cert',creds/'key')

    def identify(s):
        return pins.index(hashlib.sha256(s.getpeercert(binary_form=True)).hexdigest())

    def send(client):
        with client,ctx.wrap_socket(client,server_side=True) as stream:
            peer=identify(stream)
            require(peer in (4,8))
            with stream.makefile('rb') as replies:
                for name,file,size,algo,pin in FILES:
                    with file.open('rb') as source:
                        for row in iter(lambda:source.read(1<<20),b''):
                            stream.sendall(row)
                    require(replies.read(len(ACK))==ACK)
            return peer

    if not seat:
        with socket.socket() as listener,ThreadPoolExecutor(2) as pool:
            listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            listener.bind(address)
            listener.listen(2)
            listener.settimeout(90)
            for _,file,size,algo,pin in FILES:
                check(file,size,algo,pin)
            clients=[]
            for _ in range(2):
                client,_=listener.accept()
                client.settimeout(90)
                clients.append(pool.submit(send,client))
            require({f.result() for f in clients}=={4,8})
        return

    for trial in range(20):
        try:
            client=socket.create_connection(address,timeout=3)
            break
        except OSError:
            time.sleep(1)
    else:
        raise TimeoutError('source unreachable')
    client.settimeout(90)
    with client,ctx.wrap_socket(client) as s:
        require(identify(s)==0)
        for name,_,size,algo,pin in FILES:
            tmp=dest/(name+'.partial')
            with tmp.open('xb') as f:
                remaining=size
                while remaining:
                    data=s.recv(min(remaining,1<<20))
                    require(data)
                    f.write(data)
                    remaining-=len(data)
                f.flush()
                os.fsync(f.fileno())
            check(tmp,size,algo,pin)
            os.link(tmp,dest/name)
            tmp.unlink()
            print(seat,name,size,'verified',flush=True)
            s.sendall(ACK)


if __name__=='__main__':
    connect(int(sys.argv[1]),Path(sys.argv[2]),Path(sys.argv[3]))
