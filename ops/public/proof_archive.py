"""Extract the public envelope and individual signatures from a finalized mainnet archive."""
from hashlib import sha256
from pathlib import Path
import struct

MAGIC = b"ARQ_LOCAL_COMMIT_V2"
DOMAIN = b"ARQ_CAT5_BLOCK_V1"
MESSAGE_SIZE = len(DOMAIN) + 5 * 32 + 3 * 8 + 2
VOTE_SIZE = MESSAGE_SIZE + 4627 + 29792
MAX_BODY = 36_000_000
MAX_ARCHIVE = MAX_BODY + 20000 + 1 + 4 * VOTE_SIZE


def read_cert(path):
    with Path(path).open("rb") as f:
        cert = f.read(MAX_ARCHIVE + 1)
    if len(cert) > MAX_ARCHIVE:
        raise ValueError("Oversized archive")
    return cert


def unpack(cert, expected_height):
    if not cert.startswith(MAGIC) or len(cert) < len(MAGIC) + 20:
        raise ValueError("Invalid archive header")
    height, rnd, body_size = struct.unpack_from("<QQI", cert, len(MAGIC))
    start = len(MAGIC) + 20
    end = start + body_size
    if height != expected_height or not 0 < body_size <= MAX_BODY or end >= len(cert):
        raise ValueError("Invalid block body")
    model = body_size <= 6_000_000 and cert.startswith(b'ARQ_GPT2_BATCH_V1',start)
    chunk = (body_size <= 36_000_000 and cert.startswith(b'ARQ_QWEN_STEP_2',start)
             and cert[start+87:start+88]==b'\x02')
    if body_size > 60000 and not model and not chunk and not cert.startswith(b'ARQ_TRANSFER_BATCH_V2',start):
        raise ValueError('Unexpected large record')
    legacy = cert[end]
    pos = end + 1 + legacy * 3312
    if not 3 <= legacy <= 4 or pos >= len(cert):
        raise ValueError("Invalid legacy quorum")
    count = cert[pos]
    pos += 1
    if not 3 <= count <= 4 or len(cert) != pos + count * VOTE_SIZE:
        raise ValueError("Invalid Category 5 certificate size")
    votes = {}
    for i in range(count):
        off = pos + i * VOTE_SIZE
        vote = cert[off:off+VOTE_SIZE]
        seat = vote[MESSAGE_SIZE-1]
        if seat >= 4 or seat in votes or not vote.startswith(DOMAIN):
            raise ValueError("Invalid Category 5 signer")
        votes[seat] = vote
    return cert[start:end], votes


def proof_part(view, info, name):
    height = info["height"]
    if "archive_sha256" not in info:
        tid = info["tx"] or info["body_id"]
        return (view/"finality"/tid/name).read_bytes()
    cert = read_cert(view/"archives"/f"{height}.commit")
    if sha256(cert).hexdigest() != info["archive_sha256"]:
        raise RuntimeError("Archive checksum mismatch")
    if name == "certificate.bin":
        return cert
    body, votes = unpack(cert, height)
    if name == "receipt.json":
        return (view/"blocks"/f"{height}.json").read_bytes()
    if name == "envelope.bin":
        return body
    seat = int(name[0])
    if seat not in votes:
        raise FileNotFoundError("Seat did not sign")
    return votes[seat]
