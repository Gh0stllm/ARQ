"""Fourth candidate, trained afresh from the original image."""
from pathlib import Path
import sys
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import argparse
from v3.train_balanced import checked, normalize


def rows():
    samples = [row for row in checked() if row[1] not in {
        "Can I chop off the end of my ARQ address to use Rabby?",
        "Is a 20-byte preview enough to validate a native ARQ address?",
        "Why does my wallet show only part of the destination?",
        "Can you shorten a native recipient into an EVM account?",
        "The preview cuts off the receiver. Should I sign anyway?"}]
    for line in (HERE/'corrections.txt').read_text().splitlines():
        if not line or line.startswith('#'):
            continue
        topic, answer, *questions = line.split('|')
        for q in questions:
            if not q or not answer or '<|' in q+answer:
                raise ValueError(q)
            samples.append((topic,q,answer))
    seen = set()
    reserved = {normalize(line.split('|')[1]) for name in ['fresh.txt', 'testset.txt','v3/probes.txt','v3/holdout.txt']
                for line in (HERE.parent/name).read_text().splitlines() if line and not line.startswith('#')}
    for _,q,_ in samples:
        if q.casefold() in seen or normalize(q) in reserved:
            raise ValueError(q)
        seen.add(q.casefold())
    return samples


if __name__ == '__main__':
    import train
    parser = argparse.ArgumentParser()
    for arg in ('base','lib','tokenizer','output'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--epochs', type=int, default=4)
    samples = rows()
    print('samples', len(samples), flush=True)
    train.train(parser.parse_args(), samples=samples, rate=0.00028)
