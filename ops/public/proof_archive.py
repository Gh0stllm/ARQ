"""Extract the public envelope and individual signatures from a finalized mainnet archive."""
from hashlib import sha256
from pathlib import Path
import struct
import re

MAGIC = b"ARQ_LOCAL_COMMIT_V2"
DOMAIN = b"ARQ_CAT5_BLOCK_V1"
MESSAGE_SIZE = len(DOMAIN) + 5 * 32 + 3 * 8 + 2
VOTE_SIZE = MESSAGE_SIZE + 4627 + 29792
MAX_BODY = 36_000_000
MAX_ARCHIVE = MAX_BODY + 41 + 12 * (3312 + VOTE_SIZE)
ORIGINAL = "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a"
# Only a trusted release may supply (first_height, parent_root, category5_roster).
# Database rows and endpoint callers have no authority to change the epoch.
ACTIVATION = (79125, "59bca3807866861a8cf8b47366623e03e45a79ac5ab8c8ec0fc6ac2ccddeb379", "8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6")


def profile(height):
    if ACTIVATION is not None:
        first, parent, roster = ACTIVATION
        if (type(first) is not int or first <= 4 or roster == ORIGINAL
                or not all(re.fullmatch(r"[0-9a-f]{64}", x) and int(x, 16)
                           for x in (parent, roster))):
            raise ValueError("Invalid activation pins")
        if height >= first:
            return 12, 8, roster, parent if height == first else None
    return 4, 3, ORIGINAL, None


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
             and (cert[start+87:start+88]==b'\x02' or
                  (height>=80520 and body_size<=1_109_576 and cert[start+87:start+88]==b'\x06')))
    if body_size > 60000 and not model and not chunk and not cert.startswith(b'ARQ_TRANSFER_BATCH_V2',start):
        raise ValueError('Unexpected large record')
    seats, minimum, roster, parent = profile(height)
    legacy = cert[end]
    pos = end + 1 + legacy * 3312
    if not minimum <= legacy <= seats or pos >= len(cert):
        raise ValueError("Invalid legacy quorum")
    if seats == 12:
        labels = [int.from_bytes(cert[p:p+2], 'little') for p in range(end+1, pos, 3312)]
        if len(set(labels)) != legacy or max(labels) >= seats:
            raise ValueError("Invalid precommit seats")
    count = cert[pos]
    pos += 1
    if not minimum <= count <= seats or len(cert) != pos + count * VOTE_SIZE:
        raise ValueError("Invalid Category 5 certificate size")
    votes = {}
    for i in range(count):
        off = pos + i * VOTE_SIZE
        vote = cert[off:off+VOTE_SIZE]
        seat = vote[MESSAGE_SIZE-1]
        if seat >= seats or seat in votes or not vote.startswith(DOMAIN):
            raise ValueError("Invalid Category 5 signer")
        if seats == 12 and (vote[49:81].hex() != roster
                            or (parent and vote[97:129].hex() != parent)
                            or vote[81:97] != struct.pack("<QQ", height, rnd)
                            or vote[:202] != cert[pos:pos+202]):
            raise ValueError("Unexpected signing epoch")
        votes[seat] = vote
    return cert[start:end], votes


def proof_part(view, info, name):
    height = info["height"]
    seats = profile(height)[0]
    if name not in ("receipt.json", "envelope.bin", "certificate.bin"):
        if name not in {f"{i}.vote" for i in range(seats)}:
            raise FileNotFoundError("Unknown vote file")
    if "archive_sha256" not in info:
        if seats == 12:
            raise ValueError("Missing distributed archive digest")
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
    seat = int(name.split(".")[0])
    if seat not in votes:
        raise FileNotFoundError("Seat did not sign")
    return votes[seat]


def successor_record(state, height, chain):
    """Read the local Rust worker's post-commit files, including catch-up heights.

    Only for the protected local state directory after an authenticated transition.
    The worker verifies signatures. This reader checks framing and cross-file agreement.
    """
    if profile(height)[:2] != (12, 8):
        raise ValueError("No successor epoch at this height")
    local = Path(state)/"val-0"
    path = local/"receipts"/str(height)
    with path.open("rb") as f:
        raw = f.read(2*MAX_BODY+2049)
    if len(raw) > 2*MAX_BODY+2048 or not raw.endswith(b"\n"):
        raise ValueError("Invalid committed receipt size")
    fields = [part.split("=",1) for part in raw.decode("ascii").split()]
    expected = ["chain","height","tx","root","gas","success","output","events","deployed"]
    if [f[0] for f in fields] != expected:
        raise ValueError("Invalid committed receipt layout")
    receipt = dict(fields)
    cert = read_cert(local/"blocks"/str(height))
    body,votes = unpack(cert,height)
    import hashlib
    tx = hashlib.sha3_256(body).hexdigest()
    if (receipt["chain"] != chain or receipt["height"] != str(height)
            or receipt["tx"] != tx or receipt["success"] != "true"
            or not re.fullmatch("[0-9a-f]{64}",receipt["root"])
            or not re.fullmatch("(?:[0-9a-f]{64})?",receipt["deployed"])
            or not re.fullmatch("[0-9a-f]*",receipt["output"]) or len(receipt["output"])%2
            or not receipt["events"].isdigit() or not receipt["gas"].isdigit()
            or not 0 <= int(receipt["gas"]) < 2**64):
        raise ValueError("Invalid committed receipt")
    suffix = bytes.fromhex(tx + receipt["root"]) + struct.pack("<QB",int(receipt["gas"]),1)
    if any(v[17:49].hex()!=chain or v[129:202]!=suffix for v in votes.values()):
        raise ValueError("Receipt and local certificate disagree")
    return body,receipt,cert,path
