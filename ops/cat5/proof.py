"""Mainnet payment checkpoint. Each packet contains exactly one validator's vote."""
import argparse
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import shutil
import socket
import struct
import subprocess
import tempfile

BASE = Path("/opt/arq-cat5")
DATA = Path("/var/lib/arq-cat5")
CHAIN_STATE = Path("/var/lib/arq-chain")
CHAIN = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
HEIGHT = 3
TX = "cc4e52bfd15f54e3d28223dc737eac7cda5cedc2e01e1f325130933920c4f1e3"
DOMAIN = b"ARQ_CAT5_PAYMENT_V1"
ENROLL = b"ARQ_CAT5_ENROLL_V1"
SIZE = len(DOMAIN) + 6 * 32 + 8 + 16 + 1 + 4627 + 29792
SOCK = "/run/arq-cat5/receive.sock"

def checked(args):
    return subprocess.check_output(list(map(str, args)), text=True, timeout=90).strip()

def require(ok, why):
    if not ok:
        raise ValueError(why)

def sync_dir(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def immutable(path, blob):
    with tempfile.NamedTemporaryFile(dir=path.parent) as f:
        f.write(blob)
        f.flush()
        os.fsync(f.fileno())
        try:
            os.link(f.name, path)
        except FileExistsError:
            require(path.read_bytes() == blob, "conflicting stored record")
        sync_dir(path.parent)

def roster():
    keys = [(BASE / "public" / f"{i}.pub").read_bytes() for i in range(4)]
    require(all(len(k) == 2656 for k in keys), "wrong public key length")
    require(len({k[:2592] for k in keys}) == len({k[2592:] for k in keys}) == 4, "shared validator key")
    return hashlib.sha3_256(b"ARQ_CAT5_ROSTER_V1" + bytes.fromhex(CHAIN) + b"".join(keys)).digest()

def enroll_message(i):
    return ENROLL + bytes.fromhex(CHAIN) + roster() + struct.pack("<QB", HEIGHT, i)

def payment(seat, live=False):
    # Native verify_record re-executes every archived envelope from genesis and verifies its original quorum.
    source = CHAIN_STATE if live else DATA / "replay"
    with tempfile.TemporaryDirectory() as tmp:
        td = Path(tmp)
        (td / "genesis").mkdir()
        shutil.copyfile(source / "genesis/snapshot", td / "genesis/snapshot")
        (td / "public").symlink_to(source / "public")
        (td / "val-0").mkdir()
        (td / "val-0/blocks").symlink_to(source / f"val-{seat}/blocks")
        lines = checked([BASE / "inspect", "inspect-archive", td, HEIGHT]).splitlines()
    require(len(lines) == HEIGHT + 1 and lines[0].split()[0] == CHAIN, "wrong chain or archive")
    height, tx, sender, action, root, count, recipient, amount, success = lines[-1].split()
    require(int(height) == HEIGHT and tx == TX and action == "transfer" and success == "true" and int(count) >= 3,
            "selected successful payment is missing")
    if live:
        status = dict(x.split("=",1) for x in checked(["/opt/arq-chain/bin/arq-node","status",
                       CHAIN_STATE / f"val-{seat}/db"]).split() if "=" in x)
        require(status["chain"] == CHAIN and int(status["height"]) >= HEIGHT, "local database behind checkpoint")
        if int(status["height"]) == HEIGHT:
            require(status["root"] == root, "local database root differs from replay")
    return (DOMAIN + bytes.fromhex(CHAIN) + roster() + struct.pack("<Q", HEIGHT) +
            bytes.fromhex(tx + root + sender + recipient) + int(amount).to_bytes(16,"little"))

def sign_and_send(i):
    user = DATA / f"seat-{i}"
    message = user / f"height-{HEIGHT}.msg"
    vote = user / f"height-{HEIGHT}.vote"
    with (user / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        immutable(message, payment(i) + bytes([i]))
        if not vote.exists():
            with tempfile.TemporaryDirectory(dir=user) as tmp:
                candidate = Path(tmp) / "vote"
                checked([BASE / "arq-cat5","sign",user / "keys",message,candidate])
                checked([BASE / "arq-cat5","verify",BASE / "public" / f"{i}.pub",candidate])
                immutable(vote,candidate.read_bytes())
        blob = vote.read_bytes()
        require(len(blob) == SIZE, "wrong packet size")
        with socket.socket(socket.AF_UNIX,socket.SOCK_SEQPACKET) as s:
            s.settimeout(30)
            s.connect(SOCK)
            require(s.send(blob) == SIZE, "incomplete vote packet")
            require(s.recv(16) == b"verified", "collector rejected vote")
    print(f"seat={i} delivered_bytes={SIZE} tx={TX}",flush=True)

def check_vote(path, expected, seat):
    blob = path.read_bytes()
    require(len(blob) == SIZE and blob.startswith(expected + bytes([seat])), "unexpected payment or seat")
    checked([BASE / "arq-cat5","verify",BASE / "public" / f"{seat}.pub",path])

def receive():
    expected = payment(3)
    sockpath = Path(SOCK)
    sockpath.unlink(missing_ok=True)
    with socket.socket(socket.AF_UNIX,socket.SOCK_SEQPACKET) as s:
        s.bind(SOCK)
        os.chmod(SOCK,0o660)
        s.listen(4)
        while True:
            conn,_ = s.accept()
            with conn:
                try:
                    conn.settimeout(10)
                    _,uid,_ = struct.unpack("3i",conn.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
                    blob,_,flags,_ = conn.recvmsg(SIZE)
                    require(len(blob)==SIZE and not flags & socket.MSG_TRUNC, "invalid packet")
                    i=blob[len(expected)]
                    require(i in range(4) and uid==pwd.getpwnam(f"arq-c5-{i}").pw_uid, "wrong sender identity")
                    with tempfile.TemporaryDirectory() as tmp:
                        path=Path(tmp)/"vote"
                        path.write_bytes(blob)
                        check_vote(path,expected,i)
                    immutable(DATA/"received"/f"{i}.vote",blob)
                    conn.sendall(b"verified")
                    print(f"verified seat={i} packet_bytes={SIZE} tx={TX}",flush=True)
                except (ValueError,OSError,subprocess.SubprocessError) as e:
                    print(f"rejected vote: {e}",flush=True)

def gate():
    expected = payment(3, live=True)
    votes = sorted((BASE / "checkpoint").glob("*.vote"))
    seats=set()
    for path in votes:
        i=int(path.stem)
        require(i in range(4) and i not in seats, "duplicate or invalid voter")
        check_vote(path,expected,i)
        seats.add(i)
    require(len(seats)>=3, "insufficient Category 5 votes")
    print(f"Verified mainnet checkpoint on seat 3 height={HEIGHT} votes={sorted(seats)} tx={TX}",flush=True)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["send","receive","gate","enrollment","manifest"])
    p.add_argument("seat",nargs="?",type=int,choices=range(4))
    a=p.parse_args()
    if a.mode=="send": sign_and_send(a.seat)
    elif a.mode=="receive": receive()
    elif a.mode=="gate": gate()
    elif a.mode=="enrollment":
        import sys
        sys.stdout.buffer.write(enroll_message(a.seat))
    else:
        encode=lambda path:base64.b64encode(path.read_bytes()).decode()
        print(json.dumps(dict(chain=CHAIN,roster=roster().hex(),activation=HEIGHT,keys=[
            encode(BASE/"public"/f"{i}.pub") for i in range(4)],endorsements=[
            encode(BASE/"public"/f"{i}.sig") for i in range(4)])))
