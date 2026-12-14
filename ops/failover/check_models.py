"""Run the two historical public Qwen jobs through four isolated local workers.
The test has no RPC client, no production sockets and no signing authority.
"""
import concurrent.futures as cf
import json
import socket
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from time import monotonic,sleep


def require(ok):
    if not ok:
        raise RuntimeError('inference output or runtime mismatch')


def run(d,base,job,label):
    rows=[row.get('step',row.get('qwen_execution')) for row in job['records']]
    require(len(rows)==6 and all(r['count']==len(r['tokens'])==20 for r in rows))
    prefix=rows[0]['prompt'].copy()
    def execute(path):
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
            s.settimeout(30)
            s.connect(str(path))
            s.sendall(struct.pack('<B'+'I'*len(prefix),20,*prefix))
            s.shutdown(socket.SHUT_WR)
            with s.makefile('rb') as f:
                b=f.read(81)
            require(len(b)==80)
            return list(struct.unpack('<20I',b))
    paths=[d/str(i) for i in range(4)]
    workers=[]
    try:
        for path in paths:
            workers.append(subprocess.Popen([base/'kernel',base/(label+'.gguf'),'serve',path]))
        deadline=monotonic()+65
        while not all(p.is_socket() for p in paths):
            require(all(w.poll() is None for w in workers) and monotonic()<deadline)
            sleep(.1)
        times=[]
        with cf.ThreadPoolExecutor(4) as pool:
            for i,row in enumerate(rows):
                start=monotonic()
                results=list(pool.map(execute,paths))
                require(row['cursor']==i*20 and all(tokens==row['tokens'] for tokens in results))
                times.append(round(1000*(monotonic()-start)))
                prefix.extend(row['tokens'])
        print(json.dumps(dict(image=label,workers=4,tokens_each=120,elapsed_ms=times)),flush=True)
    finally:
        for worker in workers:
            worker.terminate()
            worker.wait()


if __name__=='__main__':
    for label,job in zip(['tuned','base'],sys.argv[2:],strict=True):
        with tempfile.TemporaryDirectory() as tmp:
            run(Path(tmp),Path(sys.argv[1]),json.loads(Path(job).read_text()),label)
