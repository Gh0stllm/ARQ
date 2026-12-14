"""Single admission writer, multiple proposers. No voting keys or network listener.

The admission writer holds the same lock as the RPC. Only an executed and
authorized body goes into the height queue. Peers never supply receipt fields.
"""
from pathlib import Path
import json
import os
import tempfile

from coordination import CHAIN, LIMIT, digest, require


def once(path, data):
    """Publish one complete immutable file. A retry must be byte-identical."""
    path = Path(path)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        name = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
            try:
                os.link(name, path)
            except FileExistsError:
                require(not path.is_symlink() and path.is_file() and
                        path.stat().st_size == len(data) and path.read_bytes() == data)
        finally:
            name.unlink(missing_ok=True)
    fd = os.open(path.parent, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def scope(parent, height):
    require(type(height) is int and 5 <= height < 2**53 and parent['chain'] == CHAIN.hex()
            and int(parent['height']) + 1 == height and len(parent['root']) == 64
            and bytes.fromhex(parent['root']).hex() == parent['root'])


def check(parent, height, body, result):
    scope(parent, height)
    require(result['success'] == 'true' and result['tx'] == digest(body).hex()
            and result['chain'] == parent['chain'] and int(result['height']) == height
            and 0 <= int(result['gas']) < 2**64 and len(result['root']) == 64
            and bytes.fromhex(result['root']).hex() == result['root'])


def enqueue(folder, parent, height, body, receipt, policy):
    check(parent, height, body, receipt)
    policy(body, receipt)
    once(Path(folder)/str(height), body)


def source(folder, height, fetch, fallback, validate):
    """Select only from the four pinned RPC peers, or execute the local idle block."""
    path = Path(folder)/str(height)
    if path.exists():
        require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= LIMIT)
        body = path.read_bytes()
        validate(body)
        return body
    for peer, body in fetch():
        require(type(peer) is int and 0 <= peer < 4)
        try:
            digest(body)
            validate(body)
        except ValueError:
            continue
        return body
    body = fallback()
    validate(body)
    return body


def publish(folder, parent, height, body, receipt, tip, verified_archive):
    """Only called after local Rust commit or successful authenticated replay.
    Peer frames must never be used as the archive or the receipt here.
    """
    check(parent, height, body, receipt)
    require(tip['chain'] == parent['chain'] and int(tip['height']) == height
            and tip['root'] == receipt['root'])
    data = verified_archive.read_bytes()
    require(data[:19] == b'ARQ_LOCAL_COMMIT_V2' and int.from_bytes(data[19:27],'little') == height
            and int.from_bytes(data[35:39],'little') == len(body)
            and data[39:39+len(body)] == body and len(data) > 39 + len(body))
    once(Path(folder)/receipt['tx'], json.dumps(receipt,sort_keys=True).encode())
