"""Match all eight non-voting workers to the four-seat public feed by height."""
import json
from pathlib import Path
import sys

from coordination import require


def compare(blocks, logs):
    results = [{} for _ in range(8)]
    require(len(logs) == 2 and len(blocks) >= 12)
    for group, lines in enumerate(logs, 1):
        for line in lines:
            if not line.startswith('{"height"'):
                continue
            row = json.loads(line)
            seat = row['seat']
            h = row['height']
            require(type(seat) is int and seat // 4 == group and type(h) is int
                    and row['voting'] is False and 0 <= row['ms'])
            slot = results[seat-4]
            require(h not in slot or slot[h]['root'] == row['root'])
            slot[h] = row
    common = set.intersection(*(set(s) for s in results))
    rows = sorted(blocks, key=lambda x:x['height'])
    require(all(a['height']+1 == b['height'] for a,b in zip(rows,rows[1:])))
    matched = [b for b in rows if b['height'] in common]
    require(len(matched) >= 12 and rows[-1]['height'] - matched[-1]['height'] <= 4
            and matched[-1]['height'] - matched[0]['height'] + 1 == len(matched))
    for block in matched:
        h = block['height']
        require(block['profile'] == 'ARQ_CAT5_BLOCK_V1' and block['votes'] == 4
                and block['seats'] == [0,1,2,3] and len(bytes.fromhex(block['root'])) == 32)
        require(all(slot[h]['root'] == block['root'] for slot in results))
    times = [b['proposed_at_unix'] for b in matched]
    intervals = [b-a for a,b in zip(times,times[1:])]
    require(min(intervals) > 0)
    return dict(first=matched[0]['height'],last=matched[-1]['height'],root=matched[-1]['root'],
                voting=4,nonVoting=8,matched=len(matched),comparisons=8*len(matched),
                maxReplayMs=max(s[b['height']]['ms'] for s in results for b in matched),
                meanSeconds=round(sum(intervals)/len(intervals),4),maxSeconds=round(max(intervals),4))


if __name__=='__main__':
    print(json.dumps(compare(json.loads(Path(sys.argv[1]).read_text())['blocks'],
                             [Path(p).read_text().splitlines() for p in sys.argv[2:]]),indent=2))
