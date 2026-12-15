"""One-shot, bounded upload controller for the root-owned local release directory.
The unprivileged producer can only read the permit. No wallet or signer access.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import time
from restore_archive import check, IMAGES, WIDTH, read

HERE = Path('/opt/arq-wa-80520')
FLAG = HERE/'upload'


def publish(path, obj):
    tmp=path.with_suffix('.tmp')
    with tmp.open('w') as f:
        json.dump(obj,f)
        f.flush()
        os.fsync(f.fileno())
    tmp.chmod(0o644)
    tmp.replace(path)


def healthy():
    g=json.loads(Path('/run/arq-qwen-guard/health.json').read_bytes())
    b=g['block']
    if (not 0<=time.time()-g['published']<7 or b['height']!=g['height']
        or b['validator_count']!=12 or b['votes']<8 or len(set(b['signers']))<8
        or b['roster']!='8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'
        or shutil.disk_usage('/var/lib').free<64*1024**3):
        raise RuntimeError('health guard')


def wait_for_guard():
    # The guard removes its file while refreshing or restarting. Revoke
    # permission immediately. A bad health report still stops the controller.
    for attempt in range(61):
        try:
            healthy()
            return
        except FileNotFoundError as exc:
            FLAG.unlink(missing_ok=True)
            if exc.filename != '/run/arq-qwen-guard/health.json' or attempt == 60:
                raise
            time.sleep(1)


def wait_for_head(height, prior):
    # The indexer writes the part first, then the snapshot and finally head.
    # Never accept the part early or retry a failed body/certificate check.
    if type(height) is not int or height <= prior:
        raise ValueError('invalid archive order')
    for attempt in range(31):
        if read('head.json')['height'] >= height:
            return
        if attempt == 30:
            raise RuntimeError('archive index ahead of published head')
        wait_for_guard()
        time.sleep(.2)


def run():
    state={}
    policy={name:1 for name,*_ in IMAGES}
    if FLAG.exists(): raise RuntimeError('already enabled')
    for name,size,sha,_ in IMAGES:
        count=(size+WIDTH-1)//WIDTH
        index=0
        h=0
        digest=hashlib.sha256()
        total=0
        changed=time.monotonic()
        while index<count:
            try:
                indexed=read(f'inference/{name}-part-{index}.json')
            except FileNotFoundError:
                if time.monotonic()-changed>300:raise RuntimeError('no progress')
                wait_for_guard()
                if index>=policy[name] or not FLAG.exists():
                    policy[name]=min(index+8,count)
                    publish(FLAG,policy)
                time.sleep(1)
                continue
            wait_for_head(indexed['height'],h)
            h,data=check(name,index,h)
            if index==0:first=h
            total+=len(data)
            digest.update(data)
            index+=1
            changed=time.monotonic()
            complete=index==count
            if complete and (total!=size or digest.hexdigest()!=sha):
                raise ValueError('image mismatch')
            state[name]=dict(name=name,verified_parts=index,parts=count,bytes=total,
                             first=first,last=h,complete=complete,sha256=digest.hexdigest() if complete else None)
            publish(HERE/'progress.json',state)
            if index%100==0 or complete:print(state[name],flush=True)
        policy[name]=count


if __name__=='__main__':
    import fcntl
    with (HERE/'publish.lock').open('a') as f:
        fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if FLAG.exists(): raise RuntimeError('permit already present')
        try:run()
        finally:FLAG.unlink(missing_ok=True)
