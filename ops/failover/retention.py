"""Bounded lossless archive storage for independent successor seats."""
import os
from pathlib import Path
import subprocess

MAXIMUM = 36_000_041 + 12 * (3312 + 34622)


def check(ok):
    if not ok:
        raise ValueError('unverified archive compression')


def unpack(path):
    check(path.is_file() and not path.is_symlink() and path.stat().st_size<=MAXIMUM+200000)
    with subprocess.Popen(['zstd','-q','-d','-M64MB','-c',path],stdout=subprocess.PIPE) as p:
        data=p.stdout.read(MAXIMUM+1)
        if len(data)>MAXIMUM:
            p.kill()
        check(p.wait(timeout=8)==0 and 41<=len(data)<=MAXIMUM)
    return data


def read(path):
    try:
        return path.read_bytes()
    except FileNotFoundError:
        packed=path.with_suffix('.zst')
        if not packed.exists():
            raise
        return unpack(packed)


def compress(path):
    raw=path.read_bytes()
    check(not path.is_symlink() and 41<=len(raw)<=MAXIMUM and raw[:19]==b'ARQ_LOCAL_COMMIT_V2'
          and int.from_bytes(raw[19:27],'little')==int(path.name))
    dest=path.with_suffix('.zst')
    if not dest.exists():
        packed=subprocess.check_output(['zstd','-q','-3','-c'],input=raw,timeout=10)
        tmp=path.with_suffix('.packing')
        with tmp.open('wb') as f:
            f.write(packed)
            f.flush()
            os.fsync(f.fileno())
        check(unpack(tmp)==raw)
        os.replace(tmp,dest)
    check(unpack(dest)==raw)
    directory=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
    try:
        os.fsync(directory)
        check(path.read_bytes()==raw)
        path.unlink()
        os.fsync(directory)
    finally:
        os.close(directory)
