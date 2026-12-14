"""Check the public receipt sample using a local ARQ certificate mirror."""
from collections import defaultdict
import csv
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent


def load_sample():
    report = json.loads((HERE / 'chat-capacity.json').read_text())
    by_height = defaultdict(list)
    seen = set()
    with (HERE / 'chat-turns.csv').open() as f:
        rows = list(csv.DictReader(f))
    expected = sum(run['replies'] for run in report['runs'])
    for r in rows:
        if r['result'] == '429':
            if r['prompt_id'] or r['reply_id']:
                raise ValueError('unexpected receipts on rejected request')
            continue
        if r['result'] != 'ok':
            raise ValueError('unexpected result')
        for phase in ('prompt', 'reply'):
            key = r[phase + '_id']
            if not re.fullmatch('[0-9a-f]{64}', key) or key in seen:
                raise ValueError('invalid or repeated commitment')
            seen.add(key)
            by_height[int(r[phase + '_block'])].append((key, r['model'], phase))
    if len(seen) != 2 * expected or len(rows) != sum(run['requests'] for run in report['runs']):
        raise ValueError('wrong sample size')
    return report['certified_blocks'], by_height


def verify_sample():
    sys.path[:0] = ['/opt/arq-public', '/opt/arq-q20', '/opt/arq-chain']
    from restore import read, verify
    import ai_activity
    import merkle

    chain, by_height = load_sample()
    times = []
    count = 0
    for h in range(chain['first'], chain['last'] + 1):
        block, raw = verify(h)
        if len(set(block['seats'])) < 8:
            raise ValueError(f'no quorum at {h}')
        times.append(block['proposed_at_unix'])
        for key, model, phase in by_height.pop(h, []):
            proof = read(f'qwen/{key}.json')
            siblings = [bytes.fromhex(s) for s in proof['siblings']]
            if (proof['height'] != h or not raw.startswith(b'ARQ_QWEN_PAY_1')
                    or not merkle.verify(raw[14:55], bytes.fromhex(key), proof['index'], siblings)):
                raise ValueError(f'invalid inclusion at {h}')
            event, = [e for e in block['ai_activity'] if e['id'] == key]
            fields = {k: v for k, v in event.items() if k != 'id'}
            if (event['model'], event['phase']) != (model, phase) or ai_activity.commitment(fields) != key:
                raise ValueError(f'wrong activity at {h}')
            count += 1
    if by_height:
        raise ValueError('receipt outside sample')
    dt = [b - a for a, b in zip(times, times[1:])]
    for key, value in [('min_s', min(dt)), ('mean_s', sum(dt)/len(dt)), ('max_s', max(dt))]:
        if round(value, 6) != chain[key]:
            raise ValueError(f'unexpected {key}')
    print(f'Checked {len(times)} certificates and {count} load-test events')


if __name__ == '__main__':
    verify_sample()
