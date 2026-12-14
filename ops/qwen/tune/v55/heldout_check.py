"""Additional wordings frozen after model selection. Report separately from development scores."""
from test_candidate import HERE, prompts, run
from recipients import balanced
from fees import correction,rows,normalize
from pathlib import Path
import argparse


def heldout():
    used={normalize(q) for _,q,_ in prompts()+list(rows())}
    used.update(normalize(q) for q,_ in list(correction())+list(balanced()))
    for line in (HERE/'holdout.txt').read_text().splitlines():
        key,q,topic=line.split('|')
        if normalize(q) in used:
            raise ValueError(key)
        used.add(normalize(q))
        yield 'heldout/'+key,q,topic


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['routed','portable'])
    for arg in ('tokenizer','binary','image'):
        parser.add_argument(arg,type=Path)
    run(parser.parse_args(),HERE,heldout)
