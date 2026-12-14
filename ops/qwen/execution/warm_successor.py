"""Recompute the next committed Qwen prefix on each local seat outside the proposal slot."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import argparse
import hashlib
import socket
import struct
import subprocess
import time

BINARY=Path('/opt/arq-epoch12/arq-local-validator')


def next_slice(state):
    if state.get('active')!='true' or state.get('updated')!='11':
        return None
    prompt=list(map(int,state['prompt'].split(',')))
    tokens=list(map(int,state['tokens'].split(',')))
    total=int(state['limit'])
    if not 1<=len(prompt)<=80 or not 0<len(tokens)<total<=120 or any(not 0<=x<151936 for x in prompt+tokens):
        raise ValueError('bad checkpoint')
    return bytes([min(20,total-len(tokens))])+struct.pack('<%dI'%(len(prompt)+len(tokens)),*prompt,*tokens)


def warm(seat):
    db=Path(f'/var/lib/arq-epoch12/seat-{seat}/val-{seat}/db')
    snap=db/'snapshot'
    stamp=snap.stat()
    # A newly committed cursor must remain available for the rest of the current vote.
    if time.time()-stamp.st_mtime<.55:
        return None
    out=subprocess.check_output([BINARY,'ai-view',db],timeout=2,stderr=subprocess.DEVNULL,text=True)
    state=dict(w.split('=',1) for w in out.split() if '=' in w)
    frame=next_slice(state)
    if not frame or snap.stat().st_ino!=stamp.st_ino:
        return None
    folder=Path('/run/arq-q20' if seat<4 else '/run/arq-vote-kernel')
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(20)
        s.connect(str(folder/f'tuned-{seat%4}'))
        s.sendall(frame)
        s.shutdown(socket.SHUT_WR)
        with s.makefile('rb') as f:
            data=f.read(4*frame[0]+1)
    if len(data)!=4*frame[0] or any(t>=151936 for t in struct.unpack('<%dI'%frame[0],data)):
        raise ValueError('invalid execution result')
    return hashlib.sha256(frame+data).digest()


def main(group,duration):
    seen={}
    end=time.monotonic()+duration
    with ThreadPoolExecutor(4) as pool:
        while duration==0 or time.monotonic()<end:
            jobs=[]
            for seat in range(4*group,4*group+4):
                try:
                    st=Path(f'/var/lib/arq-epoch12/seat-{seat}/val-{seat}/db/snapshot').stat()
                    if st.st_mtime_ns!=seen.get(seat) and time.time()-st.st_mtime>=.55:
                        jobs.append((seat,st.st_mtime_ns,pool.submit(warm,seat)))
                except OSError:
                    continue
            results=[]
            for seat,stamp,j in jobs:
                try:
                    result=j.result()
                    seen[seat]=stamp
                    if result:
                        results.append(result)
                except (OSError,ValueError,KeyError,subprocess.SubprocessError) as error:
                    print('deferred',seat,type(error).__name__,flush=True)
            if results and len(set(results))>1:
                print('prepared',len(results),'distinct',len(set(results)),flush=True)
            time.sleep(.24)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('group',type=int,choices=(0,1,2))
    p.add_argument('--seconds',type=int,default=120)
    args=p.parse_args()
    if args.group and args.seconds==0:
        import sys
        import threading
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import warm_open
        listener=threading.Thread(target=warm_open.serve,args=(args.group,),daemon=True)
        listener.start()
    main(args.group,args.seconds)
