"""Offline proposal tests on a verified database copy and its next transaction batch."""
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from time import monotonic

from coordination import Round, NONE, digest, leader


def rejected(fn, *args):
    try:
        fn(*args)
    except ValueError:
        return
    raise RuntimeError('invalid proposal accepted')


def run(exe, db, batch):
    if not __debug__:
        raise RuntimeError('assertions required')
    tip = json.loads((db / 'anchor.json').read_text())
    parent = bytes.fromhex(tip['root'])
    height = tip['height'] + 1
    snapshot = db / 'snapshot'
    assert sha256(snapshot.read_bytes()).hexdigest() == tip['sha256']
    idle = bytes.fromhex(dict(x.split('=', 1) for x in subprocess.check_output(
        [exe, 'preview-empty', db], text=True).split())['body'])
    assert idle != batch
    start = monotonic()
    cases = 0
    for view in range(3):
        with tempfile.TemporaryDirectory() as tmp:
            def seat(i):
                return Round(Path(tmp) / str(i), i, height, parent, exe, db, db)
            seats = range(12)
            for i in seats:
                seat(i).create()
            primary = leader(height, view)
            reports = [(i, seat(i).prepare(view)) for i in seats]
            r = seat(primary)
            rejected(r.offer, view, reports[:7], lambda _: batch)
            rejected(r.offer, view, reports[:7] + reports[:1], lambda _: batch)
            rejected(r.offer, view, reports[:7] + [(7, reports[8][1])], lambda _: batch)
            rejected(r.offer, view, reports[:7] + [(7, bytes(32) + reports[7][1][32:])], lambda _: batch)
            rejected(r.offer, view, reports, lambda _: batch[:-1])
            assert r.offer(view, reports, lambda _: batch) == batch
            assert seat(primary).offer(view, reports, lambda _: idle) == batch
            rejected(seat(primary).accept, (primary+1)%12, view, batch)
            votes = [(i, seat(i).accept(primary, view, batch)) for i in range(8)]
            rejected(seat(0).accept, primary, view, idle)
            rejected(r.selected, view, votes[:7], batch)
            rejected(r.selected, view, votes, idle)
            assert r.selected(view, votes, batch) == batch

            # Lose the proposer and its three co-located seats, reopen every
            # surviving journal and supply a different valid local candidate.
            live = [i for i in seats if i//4 != primary//4]
            new = view + 1
            backup = leader(height, new)
            assert backup in live
            fresh = [(i, seat(i).prepare(new)) for i in live]
            r = seat(backup)
            rejected(r.offer, new, fresh, lambda _: idle)
            rejected(r.selected, new, fresh, batch)
            rejected(r.prepare, view)
            rejected(r.accept, primary, view, batch)
            survivor = backup if backup < 8 else next(i for i in live if i < 8)
            recovered = r.offer(new, fresh, seat(survivor).recover)
            assert recovered == batch
            acks = [(i, seat(i).accept(backup, new, recovered)) for i in live]
            assert seat(backup).selected(new, acks, recovered) == batch
            # Check every possible recovery quorum independently of the outage.
            all_rows = [(i, seat(i).prepare(new+1)) for i in seats]
            for quorum in combinations(all_rows, 8):
                assert r._reports(new+1, quorum) == digest(batch)
                cases += 1
            wrong = Round(Path(tmp) / '0', 0, height, bytes([1])*32, exe, db, db)
            rejected(wrong.prepare, new+2)
            assert NONE != digest(batch)
            conn = sqlite3.connect(Path(tmp) / '0')
            with conn:
                conn.execute('UPDATE local SET body=?', (idle,))
            conn.close()
            rejected(seat(0).prepare, new+2)
    assert sha256(snapshot.read_bytes()).hexdigest() == tip['sha256']
    print(json.dumps(dict(height=height, bytes=len(batch), tx=digest(batch).hex(),
                          hostLossCases=3, quorumSubsets=cases, unchanged=True,
                          seconds=round(monotonic()-start, 3), signed=False)))


if __name__ == '__main__':
    run(Path(sys.argv[1]).resolve(), Path(sys.argv[2]), Path(sys.argv[3]).read_bytes())
