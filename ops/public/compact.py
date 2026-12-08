"""Share exact finalized certificate bytes while retaining two separate physical copies."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
import time

from proof_archive import MAX_ARCHIVE

STATE = Path("/var/lib/arq-chain")
VIEW = Path("/var/lib/arq-public/view")
PROGRESS = Path("/var/lib/arq-archive-storage")


def sync_dir(directory):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def identity(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns


def read_original(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or not 0 < st.st_size <= MAX_ARCHIVE:
            raise ValueError(f"Unexpected archive at {path}")
        data = f.read(MAX_ARCHIVE + 1)
        if len(data) != st.st_size or identity(os.fstat(fd)) != identity(st):
            raise RuntimeError(f"Archive changed while reading {path}")
        return st, data


def share(source, original, dst, candidate):
    src_stat, src_bytes = original
    dst_stat, dst_bytes = candidate
    if os.path.samestat(src_stat, dst_stat) or dst_bytes != src_bytes:
        return
    # Both directories are on one ext4 mount. The historic destination is always
    # available, including through a power loss before the atomic replacement.
    temp = dst.with_name(".share-" + dst.name)
    temp.unlink(missing_ok=True)
    try:
        os.link(source, temp, follow_symlinks=False)
        if (identity(temp.lstat()) != identity(src_stat)
                or identity(dst.lstat()) != identity(dst_stat)):
            raise RuntimeError(f"Archive changed before replacement at {dst}")
        os.replace(temp, dst)
        sync_dir(dst.parent)
    finally:
        temp.unlink(missing_ok=True)


def compact_height(state, view, h):
    paths = [state/f"val-{seat}"/"blocks"/str(h) for seat in range(4)]
    records = [read_original(p) for p in paths]
    info = json.loads((view/"blocks"/f"{h}.json").read_bytes())
    if info.get("height") != h:
        raise ValueError("Publication height mismatch")
    primary, first = paths[0], records[0]
    if "archive_sha256" in info:
        primary = view/"archives"/f"{h}.commit"
        first = read_original(primary)
        if hashlib.sha256(first[1]).hexdigest() != info["archive_sha256"] or first[1] != records[0][1]:
            raise ValueError(f"Public archive differs from seat 0 at height {h}")
    if os.path.samestat(first[0], records[2][0]):
        raise RuntimeError(f"Independent recovery copy missing at height {h}")
    if primary != paths[0]:
        share(primary, first, paths[0], records[0])
    share(primary, first, paths[1], records[1])
    share(paths[2], records[2], paths[3], records[3])


def run():
    with (PROGRESS/"lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        marker = PROGRESS/"height"
        last = int(marker.read_text()) if marker.exists() else 3
        while True:
            head = json.loads((VIEW/"head.json").read_bytes())["height"]
            # Consensus and the public projection have finished before sharing begins.
            if last + 1 >= head:
                time.sleep(1)
                continue
            compact_height(STATE, VIEW, last+1)
            tmp = marker.with_suffix(".next")
            with tmp.open("w") as f:
                f.write(str(last+1))
                f.flush()
                os.fsync(f.fileno())
            tmp.replace(marker)
            sync_dir(PROGRESS)
            last += 1


if __name__ == "__main__":
    run()
