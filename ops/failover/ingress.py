"""Bounded candidate transport and durable ARQ proposal selection.
Authenticated peers may supply bytes, never a root, receipt or validator identity.
"""
import os
from pathlib import Path
import struct
import time
import zlib
from agreement import agreement
from coordination import LIMIT, REPORT, Round, require

MAX_ARCHIVE = LIMIT + 41 + 12 * (3312 + 34622)
BOUNDS = dict(instant=65536, promise=REPORT.size, accepted=LIMIT, offer=36+LIMIT,
              archive=MAX_ARCHIVE, body=LIMIT, prevote=3312, precommit=3312,
              cat5=34622, selection=8192, approval=1024)
HEADER = struct.Struct('!BII')


def send_payload(conn, kind, data):
    require(type(data) is bytes and len(data) <= BOUNDS[kind])
    if len(data) >= 65536 and kind in ('body','offer','accepted','archive'):
        from weight_codec import encode
        wire = encode(kind, data)
        if wire is not None:
            conn.sendall(HEADER.pack(2, len(data), len(wire)))
            conn.sendall(wire)
            return
    encoded = zlib.compress(data, 1) if len(data) >= 65536 else data
    compressed = len(encoded) < len(data)
    if not compressed:
        encoded = data
    conn.sendall(HEADER.pack(int(compressed), len(data), len(encoded)))
    if encoded:
        conn.sendall(encoded)


def receive_payload(conn, kind, read):
    flag, size, length = HEADER.unpack(read(conn, HEADER.size))
    require(size <= BOUNDS[kind] and ((flag == 0 and length == size) or
            (flag == 1 and 0 < length < size) or
            (flag == 2 and 0 < length < size and size-length <= 1048576
             and kind in ('body','offer','accepted','archive'))))
    data = read(conn, length)
    require(len(data) == length)
    if flag == 2:
        from weight_codec import expand
        data = expand(kind, data, size)
    elif flag:
        stream = zlib.decompressobj()
        try:
            data = stream.decompress(data, size + 1)
        except zlib.error as error:
            raise ValueError('invalid compressed payload') from error
        require(stream.eof and not stream.unused_data and not stream.unconsumed_tail)
    require(len(data) == size)
    return data or None


def persist(dest, data):
    tmp = dest.with_name(dest.name + '.part')
    with tmp.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(dest)
    fd = os.open(dest.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def select(root, db, exe, me, height, parent, target, source, pull, fetch, replay, *, filter_offer=None, policy=None):
    """The caller holds the exclusive seat lock. Clock is monotonic.
    Each contender executes the winning body against its own certified parent.
    A restart cannot create a new journal for a previously entered height.
    """
    root = Path(root)
    bus = root/'rounds'/str(height)
    state = Round(bus/'proposal.db', me, height, parent, exe, root, db)
    state.policy = policy
    if not bus.exists():
        bus.mkdir(mode=0o700)
        fd = os.open(bus.parent, os.O_DIRECTORY | os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        state.create()
    require(state.path.is_file())
    def publish(kind, wire):
        path = bus/kind
        if not path.exists() or path.read_bytes() != wire:
            persist(path, wire)

    def lookup(peer, kind):
        if peer != me:
            data = fetch(peer, height, kind)
        else:
            path = bus/kind
            data = path.read_bytes() if path.is_file() else None
        if filter_offer and data and kind == 'offer' and filter_offer(data):
            return None
        return data

    time.sleep(max(0, target-time.monotonic()))
    result = agreement(state, target, source, publish,
                       lambda kind: pull(height, kind), lookup, replay)
    if result is None:
        return None
    view, body = result
    dest = bus/'candidate.tx'
    require(not dest.exists() or dest.read_bytes() == body)
    publish('candidate.tx', body)
    publish('selected', str(view).encode('ascii'))
    return view, body
