"""Cross-check the saved public run against the independent ARM run and observer log."""
import json
from pathlib import Path
import statistics

ROOT = Path(__file__).resolve().parent


def check():
    run = json.loads((ROOT / 'mainnet-run.json').read_text())
    reference = (ROOT.parent / 'safety/evidence/portable-long-arm.jsonl').read_text()
    expected = json.loads(reference.splitlines()[1])['tokens']
    log = list(map(json.loads, (ROOT / 'mainnet-timing.jsonl').read_text().splitlines()))
    index = {r['height']: r for r in log}
    assert [r['height'] for r in log] == list(range(62115, 62221))
    assert all(r['votes'] == 4 for r in log)
    assert len(run['records']) == 6
    first = run['records'][0]['qwen_execution']
    assert first['kind'] == 'open' and first['limit'] == 120
    assert run['fee'] == 100000 + len(first['prompt'])*80000 + 120*110000 == 14820000
    ids, intervals = [], []
    for height, block in enumerate(run['records'], 62214):
        step = block['qwen_execution']
        seen = index[height]
        assert height == block['height'] and seen['root'] == block['root']
        assert seen['archive'] == block['archive_sha256']
        assert seen['transactions'] == block['transaction_count']
        assert block['profile'] == 'ARQ_CAT5_BLOCK_V1' and block['seats'] == [0, 1, 2, 3]
        assert step['model'] == first['model'] and step['request'] == first['request']
        assert step['cursor'] == len(ids) and len(step['tokens']) == step['count'] == 20
        if ids:
            assert step['kind'] == 'continue' and step['parent'] == index[height-1]['root']
        ids.extend(step['tokens'])
        intervals.append(seen['interval'])
    assert ids == expected and len(ids) == 120
    print('120/120 match. Mean proposal interval in seconds', statistics.mean(intervals))


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run with assertions enabled')
    check()
