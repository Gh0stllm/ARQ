"""Train from the original pinned image. Never merge into an already quantized fine-tune."""
from pathlib import Path
import argparse
import sys
import random
import re
import unicodedata

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from corpus import pairs


def normalize(text):
    return re.sub(r'[^a-z0-9]+', '', unicodedata.normalize('NFKC', text).casefold())


def examples():
    for row in pairs():
        if row[1] != "Are you fully onchain?":  # same normalized text as the historical mode test
            yield row
    for line in (HERE / 'additions.txt').read_text().splitlines():
        if line.startswith('#'):
            continue
        topic, answer, *questions = line.split('|')
        if not questions:
            raise ValueError(line)
        for question in questions:
            yield topic, question, answer
    rng = random.Random(143)
    for op, words in [('×', ['times', 'multiplied by']), ('+', ['plus', '+']), ('-', ['minus', 'minus'])]:
        done = set()
        while len(done) < 18:
            x, y = rng.randrange(10, 25), rng.randrange(2, 10)
            if (x,y) in done or (x,y) in [(13,3), (17,8), (14,4)]:
                continue
            done.add((x,y))
            result = {'×':x*y, '+':x+y, '-':x-y}[op]
            verb = rng.choice(['What is', 'Calculate', 'How much is'])
            yield 'math', f'{verb} {x} {rng.choice(words)} {y}?', f'{x} {op} {y} = {result}.'


def checked():
    rows = list(examples())
    held = {normalize(line.split('|')[1]) for file in [HERE.parent/'testset.txt', HERE.parent/'fresh.txt', HERE/'probes.txt', HERE/'holdout.txt'] if file.exists()
            for line in file.read_text().splitlines() if line and not line.startswith('#')}
    seen = set()
    for topic, q, a in rows:
        if not q.strip() or not a.strip() or '<|' in q+a or normalize(q) in held or q.casefold() in seen:
            raise ValueError(q)
        seen.add(q.casefold())
    return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ('base','lib','tokenizer','output'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--epochs', type=int, default=4)
    args = parser.parse_args()
    import train
    rows = checked()
    print('samples', len(rows), flush=True)
    train.train(args, samples=rows, rate=0.00031)
