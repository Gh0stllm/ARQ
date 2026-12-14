"""Host-local, inactive signing identities. Only public possession proofs leave the host."""
import base64
import fcntl
import json
import os
from pathlib import Path
import resource
import socket
import stat
import sys
import tempfile
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec

def check(condition):
    if not condition:
        raise ValueError("host, key or permissions mismatch")

def main():
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0,0))
    host, first, challenge=sys.argv[1:]
    start=int(first)
    check(start in (0,4,8) and host==socket.gethostname().split('.')[0] and os.geteuid()==0)
    check(len(challenge)==64 and bytes.fromhex(challenge).hex()==challenge)
    path=Path('/var/lib/arq-instant-standby-v1')
    lock=Path('/run/arq-instant-standby.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    if not path.exists() and not path.is_symlink():
        temp=Path(tempfile.mkdtemp(dir=path.parent,prefix='.arq-instant-'))
        for seat in range(start,start+4):
            key=ec.generate_private_key(ec.SECP256K1())
            with (temp/f'seat-{seat}.pem').open('xb') as out:
                out.write(key.private_bytes(ser.Encoding.PEM,ser.PrivateFormat.PKCS8,ser.NoEncryption()))
                out.flush()
                os.fsync(out.fileno())
        os.rename(temp,path)
        for folder in [path,path.parent]:
            fd=os.open(folder,os.O_RDONLY|os.O_DIRECTORY)
            os.fsync(fd)
            os.close(fd)
    check(path.resolve()==path and path.is_dir() and path.stat().st_uid==0 and stat.S_IMODE(path.stat().st_mode)==0o700)
    for seat in range(start,start+4):
        src=path/f'seat-{seat}.pem'
        s=src.lstat()
        check(stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600)
        key=ser.load_pem_private_key(src.read_bytes(),None)
        check(isinstance(key.curve,ec.SECP256K1))
        pub=key.public_key()
        message=f'ARQ_INSTANT_POSSESSION_V1/{seat}/{challenge}'.encode('ascii')
        sig=key.sign(message,ec.ECDSA(hashes.SHA256()))
        pub.verify(sig,message,ec.ECDSA(hashes.SHA256()))
        print(json.dumps(dict(seat=seat,public=pub.public_bytes(ser.Encoding.X962,ser.PublicFormat.UncompressedPoint).hex(),
                              proof=base64.b64encode(sig).decode('ascii'))))

if __name__=='__main__':
    main()
