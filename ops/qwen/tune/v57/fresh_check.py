"""Additional probes chosen after the v5.7 parameters were frozen."""
from check_wallet import checks,HERE,run
from balances import rows,correction,balanced,samples,normalize
from pathlib import Path
import argparse


def new_cases():
    seen={normalize(q) for _,q,_ in checks()+list(rows())}
    seen.update(normalize(q) for q,_ in list(correction())+list(balanced())+list(samples()))
    for line in (HERE/'fresh.txt').read_text().splitlines():
        key,q,topic=line.split('|')
        if normalize(q) in seen:
            raise ValueError(key)
        seen.add(normalize(q))
        yield 'fresh/'+key,q,topic


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['routed','portable'])
    for arg in ('tokenizer','binary','image'):
        p.add_argument(arg,type=Path)
    run(p.parse_args(),HERE,new_cases)
