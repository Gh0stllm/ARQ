"""Durable proposal coordination before Rust selection. No signing or ledger writes.
The caller owns authenticated peer identities and a locally certified parent.
Crash recovery only. Reports are not transferable proofs.
"""
from contextlib import contextmanager
from hashlib import sha3_256
import os
from pathlib import Path
import sqlite3
import struct
import subprocess
import tempfile

CHAIN = bytes.fromhex('72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f')
SET = bytes.fromhex('ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101')
REPORT = struct.Struct('!32sBii32s')
NONE = bytes(32)
LIMIT = 36_000_000


def require(ok):
    if not ok:
        raise ValueError('invalid or conflicting proposal state')


def index(n, limit):
    require(type(n) is int and 0 <= n < limit)
    return n


def leader(height, view):
    turn = height - 7 + view
    return 4 * (turn % 3) + (turn // 3) % 4


def digest(body):
    require(type(body) is bytes and 0 < len(body) <= LIMIT)
    return sha3_256(body).digest()


class Round:
    def __init__(self, path, seat, height, parent, validator, root, db):
        self.policy = None
        self.path = Path(path).resolve()
        self.seat = index(seat, 12)
        self.height = index(height, 2**53)
        require(height > 4 and type(parent) is bytes and len(parent) == 32 and parent != NONE)
        self.parent = parent
        self.scope = sha3_256(b'ARQ_PREPARE_V1' + CHAIN + SET +
                               height.to_bytes(8, 'big') + parent).digest()
        self.exe = Path(validator).resolve()
        self.root, self.db = Path(root), Path(db)

    def create(self):
        # Exactly once per local seat and height. Never recreate missing state on restart.
        fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        with self._write() as conn:
            conn.execute('CREATE TABLE local(scope BLOB, seat INTEGER, promised INTEGER, '
                         'accepted INTEGER, body BLOB, offer_view INTEGER, offer BLOB, checksum BLOB)')
            conn.execute('INSERT INTO local VALUES(?,?,-1,-1,NULL,-1,NULL,NULL)', (self.scope, self.seat))
        fd = os.open(self.path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    @contextmanager
    def _write(self):
        conn = sqlite3.connect(self.path.as_uri() + '?mode=rw', uri=True, timeout=5)
        try:
            conn.execute('PRAGMA synchronous=EXTRA')
            with conn:
                conn.execute('BEGIN IMMEDIATE')
                yield conn
                (row,) = conn.execute('SELECT * FROM local')
                conn.execute('UPDATE local SET checksum=?', (self._checksum(row),))
        finally:
            conn.close()

    @staticmethod
    def _checksum(row):
        scope, seat, promised, accepted, body, offered, offer, _ = row
        raw = struct.pack('!32sBiii', scope, seat, promised, accepted, offered)
        for value in (body, offer):
            raw += NONE if value is None else digest(value)
        return sha3_256(b'ARQ_PROPOSAL_RECORD_V1' + raw).digest()

    def _load(self, conn):
        (row,) = conn.execute('SELECT * FROM local')
        scope, seat, promised, accepted, body, offered, offer, checksum = row
        require(checksum == self._checksum(row))
        require(scope == self.scope and seat == self.seat)
        require(-1 <= accepted <= promised and -1 <= offered <= promised)
        require((accepted == -1) == (body is None) and (offered == -1) == (offer is None))
        return promised, accepted, body, offered, offer

    def _preview(self, body):
        tx = digest(body)
        if self.policy is not None:
            self.policy(body)
        with (self.db / 'snapshot').open('rb') as f:
            require(f.read(47) == b'ARQ_LOCAL_DB_V1' + CHAIN)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'body'
            path.write_bytes(body)
            result = subprocess.run([self.exe, 'check-candidate', self.root, self.db, str(self.seat),
                                     str(self.height), self.parent.hex(), path],
                                    capture_output=True, timeout=30, text=True)
        require(result.returncode == 0)
        fields = dict(x.split('=', 1) for x in result.stdout.split())
        require(fields['tx'] == tx.hex() and fields['parent'] == self.parent.hex()
                and int(fields['height']) == self.height)
        return tx

    def promised(self):
        conn = sqlite3.connect(self.path.as_uri() + '?mode=ro', uri=True)
        try:
            return self._load(conn)[0]
        finally:
            conn.close()

    def decision(self, reports, body):
        # Later promises preserve evidence of acceptance at a prior ballot.
        # All eight must still report that same acceptance directly.
        seen = set()
        at = None
        expected = digest(body)
        for peer, wire in reports:
            index(peer, 12)
            require(peer not in seen and type(wire) is bytes and len(wire)==REPORT.size)
            scope, sender, promised, accepted, tx = REPORT.unpack(wire)
            require(scope == self.scope and sender == peer and 0 <= accepted <= promised)
            require(tx == expected and (at is None or at == accepted))
            at = accepted
            seen.add(peer)
        require(len(seen) >= 8 and self._preview(body) == expected)
        return body

    def prepare(self, view):
        index(view, 2**31)
        with self._write() as conn:
            promised, accepted, body, _, _ = self._load(conn)
            require(view >= promised)
            conn.execute('UPDATE local SET promised=?', (view,))
            return REPORT.pack(self.scope, self.seat, view, accepted,
                               NONE if body is None else digest(body))

    def _reports(self, view, reports):
        index(view, 2**31)
        seen = set()
        accepted = {}
        for peer, wire in reports:
            index(peer, 12)
            require(peer not in seen and type(wire) is bytes and len(wire) == REPORT.size)
            scope, sender, promised, ballot, tx = REPORT.unpack(wire)
            require(scope == self.scope and sender == peer and promised == view)
            require(-1 <= ballot <= view and (ballot == -1) == (tx == NONE))
            require(accepted.setdefault(ballot, tx) == tx)
            seen.add(peer)
        require(len(seen) >= 8)
        return accepted[max(accepted)]

    def offer(self, view, reports, source):
        """source(required_hash) returns the inherited body, or local work for NONE."""
        expected = self._reports(view, reports)
        require(leader(self.height, view) == self.seat)
        with self._write() as conn:
            promised, accepted, prior, offered, offer = self._load(conn)
            require(view == promised)
            if offered == view:
                require(expected == NONE or digest(offer) == expected)
                return offer
        # A surviving proposer may supply the value from this very database.
        # Release the lock before fetching, then recheck the view and any race.
        body = source(expected)
        tx = self._preview(body)
        require(expected == NONE or expected == tx)
        with self._write() as conn:
            promised, accepted, prior, offered, offer = self._load(conn)
            require(view == promised)
            if offered == view:
                require(expected == NONE or digest(offer) == expected)
                return offer
            require(accepted != view or prior == body)
            conn.execute('UPDATE local SET offer_view=?, offer=?', (view, body))
            return body

    def accept(self, peer, view, body):
        index(view, 2**31)
        require(index(peer, 12) == leader(self.height, view))
        with self._write() as conn:
            promised, accepted, prior, offered, offer = self._load(conn)
            require(view == promised and (accepted != view or prior == body))
            require(peer != self.seat or (offered == view and offer == body))
            tx = self._preview(body)
            conn.execute('UPDATE local SET accepted=?, body=?', (view, body))
            return REPORT.pack(self.scope, self.seat, view, view, tx)

    def recover(self, tx):
        with self._write() as conn:
            _, _, body, _, _ = self._load(conn)
            require(body is not None and digest(body) == tx)
            return body

    def selected(self, view, reports, body):
        reports = list(reports)
        tx = self._reports(view, reports)
        require(all(REPORT.unpack(wire)[3] == view for _, wire in reports))
        require(tx != NONE and self._preview(body) == tx)
        return body
