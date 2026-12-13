"""Pinned local execution backend. Each seat has a single CPU-only context."""
import hashlib,os,time,subprocess,tarfile
from pathlib import Path
from contextlib import contextmanager,ExitStack
from manifest import WIDTH,SIZE,RUNTIME,MODEL
from trial import check_file,archive,base,tag,log,clock,sha,parallel
from qwen_decode import decode
import http.client,json

IMAGE=Path('restored.gguf')
RUNTIME_DIR=Path('llama-b13171').resolve()
def reconstruct():
    start=clock()
    manifest=Path('qwen_chunks.txt').read_text().splitlines()
    assert len(manifest)==34
    with IMAGE.open('wb') as f:
        for i,digest in enumerate(manifest):
            # The full four-seat replay also checks every signature and state root.
            h=i+5
            with archive(0,h).open('rb') as block:
                assert block.read(19)==b'ARQ_LOCAL_COMMIT_V2'
                assert int.from_bytes(block.read(8),'little')==h
                block.seek(39)
                assert block.read(len(tag))==tag
                block.seek(72,1)
                assert block.read(2)==bytes([2,i])
                chunk=block.read(min(WIDTH,SIZE-i*WIDTH))
                assert sha(chunk)==digest
                f.write(chunk)
    check_file(IMAGE,MODEL)
    assert IMAGE.stat().st_size==SIZE
    log('reconstructed',bytes=SIZE,model=MODEL,seconds=clock()-start)
def ready(i,proc):
    deadline=clock()+50
    while clock()<deadline and proc.poll() is None:
        c=http.client.HTTPConnection('127.0.0.1',17400+i,timeout=2)
        try:
            c.request('GET','/health')
            r=c.getresponse()
            if r.status==200 and json.loads(r.read())['status']=='ok':return
        except (OSError,http.client.HTTPException):pass
        finally:c.close()
        time.sleep(.1)
    raise RuntimeError(Path(f'worker-{i}.log').read_text()[-500:])
def stop(p):
    if p.poll() is None:
        p.terminate()
        try:p.wait(timeout=3)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
@contextmanager
def workers():
    check_file(base/'runtime.tgz',RUNTIME)
    # Extract only the pinned bundle. Never load a model from the source upload directory.
    subprocess.run(['tar','--no-same-owner','-xzf',base/'runtime.tgz'],check=True)
    reconstruct()
    with ExitStack() as group:
        procs=[]
        for i in range(4):
            out=group.enter_context(Path(f'worker-{i}.log').open('wb'))
            p=subprocess.Popen([RUNTIME_DIR/'llama-server','-m',IMAGE,'--host','127.0.0.1',
                '--port',str(17400+i),'-np','1','-t','1','-tb','1','-c','512','-ngl','0',
                '-ub','1','--cache-ram','0','--no-warmup','--cache-prompt',
                '--no-context-shift','--no-webui'],
                env=dict(os.environ,OMP_NUM_THREADS='1',LLAMA_CACHE=str(Path.cwd()),
                         LD_LIBRARY_PATH=f'{RUNTIME_DIR}:{base}/deps/usr/lib/x86_64-linux-gnu'),
                stdout=out,stderr=out)
            group.callback(stop,p)
            procs.append(p)
        parallel(lambda i:ready(i,procs[i]))
        yield procs
