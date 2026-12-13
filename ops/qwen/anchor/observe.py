"""Read-only verification on the host, outside the disposable test service."""
import json
import sys
from pathlib import Path
import guard

first, last = map(int, sys.argv[1:])
if not 1 < first < last <= guard.head() or last-first > 100:
    raise ValueError('invalid observation window')
prev = guard.row(first-1)
for height in range(first,last+1):
    prev = guard.verify(height,prev)
    committed = [Path(f'/var/lib/arq-chain/val-{i}/blocks/{height}').stat().st_mtime for i in range(4)]
    print(json.dumps(dict(event='timing',height=height,committed=committed,
                          proposed=prev[0]['proposed_at_unix'],transactions=prev[0]['transaction_count'])))
