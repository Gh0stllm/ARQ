"""Local-only lookup. Only the existing pinned TLS model proxy may ask for a short opening."""
from concurrent.futures import ThreadPoolExecutor,as_completed
from pathlib import Path
import hashlib
import os
import pwd
import socket
import socketserver
import struct
import subprocess
import time

PATH='/run/arq-qwen-in/open.sock'
BIN='/opt/arq-epoch12/arq-local-validator'


def validate(frame):
    if not (5<=len(frame)<=321 and len(frame)%4==1 and 1<=frame[0]<=20):
        raise ValueError('bad length')
    if any(x>=151936 for (x,) in struct.iter_unpack('<I',frame[1:])):
        raise ValueError('bad token')


def local(seat,frame):
    # Refuse speculative work when there is already a committed job.
    db=Path(f'/var/lib/arq-epoch12/seat-{seat}/val-{seat}/db')
    raw=subprocess.check_output([BIN,'ai-view',db],timeout=2,stderr=subprocess.DEVNULL,text=True)
    state=dict(x.split('=',1) for x in raw.split() if '=' in x)
    if frame[0]>64:
        from warm_successor import next_slice
        committed=next_slice(state)
        if not committed or frame[0]!=64+committed[0] or hashlib.sha256(committed).digest()!=frame[1:]:
            raise ValueError('checkpoint mismatch')
        frame=committed
    elif state.get('updated')!='11' or state.get('active')!='false':
        raise ValueError('busy')
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(10)
        s.connect(f'/run/arq-vote-kernel/tuned-{seat%4}')
        s.sendall(frame)
        s.shutdown(socket.SHUT_WR)
        with s.makefile('rb') as stream:
            data=stream.read(frame[0]*4+1)
    if len(data)!=frame[0]*4 or any(x>=151936 for (x,) in struct.iter_unpack('<I',data)):
        raise ValueError('invalid result')
    return hashlib.sha256(frame+data).digest()


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            s=self.request
            uid=struct.unpack('3i',s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
            if uid!=pwd.getpwnam('arq-studio').pw_uid:
                return
            s.settimeout(1)
            with s.makefile('rb') as stream:
                frame=stream.read(322)
            race=bool(frame and frame[0]>32)
            if frame and 65<=frame[0]<=84 and len(frame)==33:
                pass  # Only a digest. Each seat looks up its own committed prefix.
            else:
                if race:frame=bytes([frame[0]-32])+frame[1:]
                validate(frame)
            if time.monotonic()-self.server.last<1:
                return
            self.server.last=time.monotonic()
            start=self.server.group*4
            with ThreadPoolExecutor(4) as pool:
                if race:
                    jobs={pool.submit(local,i,frame):i for i in range(start,start+4)}
                    for job in as_completed(jobs):
                        if job.exception() is None:
                            s.sendall(bytes([jobs[job]])+job.result())
                    return
                outputs=list(pool.map(lambda i:local(i,frame),range(start,start+4)))
            if len(set(outputs))==1:
                s.sendall(outputs[0])
        except (ValueError,KeyError,OSError,subprocess.SubprocessError):
            return


def serve(group):
    if group not in (1,2):
        raise ValueError('unexpected group')
    Path(PATH).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(PATH,Handler) as server:
        # All execution authorization uses SO_PEERCRED, including after a
        # DynamicUser restart. The listener returns only a digest.
        os.chmod(PATH,0o666)
        server.group=group
        server.last=0
        server.serve_forever()
