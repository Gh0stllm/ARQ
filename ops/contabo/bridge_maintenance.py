"""Admission pause for a planned upgrade. Never changes the Robinhood contracts."""
import argparse
import fcntl
import os
import stat
from pathlib import Path

MARKER=Path('/etc/arq-bridge.pause')
LOCK=Path('/var/lib/arq-chain/submit.lock')
REASON=b'ARQ bridge maintenance v1\n'

def change(action,lock,marker):
    if action not in ('pause','resume'):
        raise ValueError('unknown operation')
    # Coordinate with ordinary proposals, including a request already in review.
    with os.fdopen(os.open(lock,os.O_RDONLY|os.O_NOFOLLOW),'rb') as guard:
        if not stat.S_ISREG(os.fstat(guard.fileno()).st_mode):
            raise ValueError('expected regular submit lock')
        fcntl.flock(guard,fcntl.LOCK_EX)
        try:
            meta=marker.lstat()
        except FileNotFoundError:
            meta=None
        if meta is not None:
            if not stat.S_ISREG(meta.st_mode) or meta.st_uid!=os.geteuid() or marker.read_bytes()!=REASON:
                raise ValueError('unrecognized maintenance file')
            if action=='resume':
                marker.unlink()
        elif action=='pause':
            with marker.open('xb') as out:
                out.write(REASON)
                out.flush()
                os.fsync(out.fileno())
        fd=os.open(marker.parent,os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        return marker.exists()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['pause','resume'])
    args=parser.parse_args()
    if os.geteuid()!=0:
        raise SystemExit('Run as the service administrator')
    print('paused' if change(args.action,LOCK,MARKER) else 'open')
