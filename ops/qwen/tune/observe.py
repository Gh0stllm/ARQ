"""Replay public certificates as arq-rpc from the installed Qwen service directory."""
import json
import sys
from pathlib import Path
import guard

start = int(sys.argv[1])
last = json.loads(Path('/run/arq-qwen-guard/health.json').read_text())['height']
first = last
while first > last - 550 and guard.row(first)[1] >= start:
    first -= 1
if first == last - 550:
    raise ValueError('interval too large')
previous = guard.row(first)
for height in range(first+1, last+1):
    previous = guard.verify(height, previous)
