"""Staging-only signed application intake. The verifier has no HTTP signing route."""
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import tempfile
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ID = re.compile('[0-9a-f]{64}')
PREFIX = '/v1/applications'
MAX_BYTES = 60_000
MAX_PENDING = 4096


class Registry:
    def __init__(self, database, validator, root, seat=2):
        self.database = Path(database)
        self.validator = Path(validator).resolve()
        self.root = Path(root).resolve()
        self.seat = str(seat)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS applications(
                    seq INTEGER PRIMARY KEY,
                    candidate TEXT NOT NULL UNIQUE,
                    checksum TEXT NOT NULL UNIQUE,
                    body BLOB NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    operator TEXT, credential BLOB, height INTEGER
                );
                CREATE UNIQUE INDEX IF NOT EXISTS unique_operator ON applications(operator)
                    WHERE status IN ('approved','selected','active');
                CREATE UNIQUE INDEX IF NOT EXISTS unique_window ON applications(height)
                    WHERE height IS NOT NULL;
            """)

    def connect(self):
        return closing(sqlite3.connect(self.database, timeout=4, isolation_level=None))

    def check(self, body, credential=None):
        # No private key or user-controlled file path crosses this boundary.
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'application'
            path.write_bytes(body)
            args = [self.validator, 'hybrid-review', self.root, self.seat, path]
            if credential is not None:
                token = Path(folder)/'credential'
                token.write_bytes(credential)
                args[1] = 'hybrid-credential'
                args.append(token)
            result = subprocess.run(args, env={}, timeout=6, capture_output=True, text=True)
            if result.returncode:
                raise ValueError('invalid submission')
            fields = dict(x.split('=', 1) for x in result.stdout.split())
            if not ID.fullmatch(fields['candidate']):
                raise ValueError('invalid candidate')
            return fields

    def submit(self, body):
        if not 0 < len(body) <= MAX_BYTES:
            raise ValueError('size')
        checksum = hashlib.sha256(body).hexdigest()
        with self.connect() as db:
            existing = db.execute('SELECT candidate FROM applications WHERE checksum=?', (checksum,)).fetchone()
            if existing:
                return existing[0], False
            candidate = self.check(body)['candidate']
            db.execute('BEGIN IMMEDIATE')
            if db.execute("SELECT count(*) FROM applications WHERE status='pending'").fetchone()[0] >= MAX_PENDING:
                raise OverflowError('queue full')
            saved = db.execute('INSERT OR IGNORE INTO applications(candidate,checksum,body) VALUES (?,?,?)',
                               (candidate, checksum, body))
            db.commit()
            return candidate, bool(saved.rowcount)

    def status(self, candidate):
        with self.connect() as db:
            row = db.execute('SELECT status,height FROM applications WHERE candidate=?', (candidate,)).fetchone()
        if row:
            return dict(candidate=candidate, status=row[0], window=row[1], staging=True)

    def approve(self, candidate, credential):
        # Local reviewer action only. Independently verify issuer signatures before reservation.
        with self.connect() as db:
            row = db.execute("SELECT body FROM applications WHERE candidate=? AND status='pending'", (candidate,)).fetchone()
            if not row:
                raise ValueError('unknown or already processed')
            fields = self.check(row[0], credential)
            if fields['candidate'] != candidate or not ID.fullmatch(fields['operator']):
                raise ValueError('candidate mismatch')
            db.execute('BEGIN IMMEDIATE')
            cur = db.execute("""UPDATE applications SET operator=?,credential=?,status='approved'
                              WHERE candidate=? AND status='pending'""", (fields['operator'], credential, candidate))
            if cur.rowcount != 1:
                raise ValueError('already processed')
            db.commit()

    def select(self, height):
        if height < 5 or height % 4 != 1:
            raise ValueError('not an admission window')
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT candidate,credential,status FROM applications WHERE height=?', (height,)).fetchone()
            if row:
                return row[:2] if row[2]=='selected' else None
            while True:
                row = db.execute("""SELECT candidate,credential FROM applications
                                    WHERE status='approved' ORDER BY seq LIMIT 1""").fetchone()
                if row is None:
                    db.commit()
                    return None
                first = int.from_bytes(row[1][32:40], 'little')
                if first > height:
                    db.commit()
                    return None
                if height+3 > first+63:
                    db.execute("UPDATE applications SET status='expired' WHERE candidate=?", (row[0],))
                    continue
                db.execute("UPDATE applications SET status='selected',height=? WHERE candidate=?", (height, row[0]))
                db.commit()
                return row

    def finish(self, height, candidate, admitted):
        # Called by the local coordinator after reading verified hybrid-status.
        with self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if admitted:
                db.execute("""UPDATE applications SET status='retired'
                              WHERE status='active' AND height % 16 = ?""", (height % 16,))
            cur = db.execute("""UPDATE applications SET status=?
                              WHERE candidate=? AND height=? AND status='selected'""",
                             ('active' if admitted else 'skipped', candidate, height))
            if cur.rowcount != 1:
                raise ValueError('window mismatch')
            db.commit()


def server(registry, port=0):
    # Single bounded worker and local test transport. No public bind in staging.
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(3)

        def log_message(self, *args):
            pass

        def reply(self, code, obj=None):
            data = json.dumps(obj or {'staging': True, 'error': code}).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if not self.path.startswith(PREFIX+'/'):
                return self.reply(404)
            candidate = self.path[len(PREFIX)+1:]
            data = registry.status(candidate) if ID.fullmatch(candidate) else None
            self.reply(200 if data else 404, data)

        def do_POST(self):
            if self.path != PREFIX:
                return self.reply(404)
            if self.headers.get('Content-Type') != 'application/octet-stream' or self.headers.get('Origin'):
                return self.reply(415)
            lengths = self.headers.get_all('Content-Length', [])
            if self.headers.get_all('Transfer-Encoding') or len(lengths)!=1 or not re.fullmatch('[0-9]{1,8}', lengths[0]):
                return self.reply(400)
            size = int(lengths[0])
            if not 0 < size <= MAX_BYTES:
                return self.reply(413)
            try:
                body = self.rfile.read(size)
                if len(body) != size:
                    return self.reply(400)
                candidate, created = registry.submit(body)
                self.reply(201 if created else 200, registry.status(candidate))
            except ValueError:
                self.reply(422)
            except (sqlite3.Error, subprocess.TimeoutExpired, OverflowError):
                self.reply(503)

    return HTTPServer(('127.0.0.1',port), Handler)


if __name__ == '__main__':
    os.umask(0o077)
    state = Registry('enrollment.sqlite', './arq-local-validator', 'net')
    with server(state, 7332) as http:
        print('Staging intake on http://127.0.0.1:7332/v1/applications', flush=True)
        http.serve_forever()
