"""Re-run both decoders with the pinned image and all previous regression prompts."""
import argparse, json
from pathlib import Path
from fees import HERE, suite, questions, correction, normalize, rows
from final_check import run as evaluate
import final_check


def cases():
    seen={normalize(q) for _,q,_ in rows()}|{normalize(q) for q,_ in correction()}
    full=suite()+list(questions())
    for line in (HERE/'gas.txt').read_text().splitlines():
        key,q,topic=line.split('|')
        full.append(('fees/'+key,q,topic))
    for key,q,topic in full:
        if normalize(q) in seen:
            raise ValueError(q)
        seen.add(normalize(q))
    if len(full)!=82:
        raise ValueError('missing regression')
    return sorted(full,key=lambda row:(row[0]!='v4/unseen/b_gas',row[1] not in [s[1] for s in full[-8:]]))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=('routed','portable'))
    for name in ('tokenizer','binary','image'):
        parser.add_argument(name,type=Path)
    evaluate(parser.parse_args(),HERE,cases)
