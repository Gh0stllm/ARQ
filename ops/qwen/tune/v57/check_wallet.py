"""The extra twelve questions are development cases from this revision onward."""
from balances import HERE,prompts,heldout,normalize,samples as mix
from final_check import run
from pathlib import Path
import argparse


def checks():
    rows=prompts()+list(heldout())
    priority=('heldout/rh','new/smart','v4/unseen/b_gas','new/cut','new/wire','v3/holdout/b_release',
              'v3/holdout/w_balance','v5/check/b_deposit','v5/check/w_safe')
    if len({normalize(q) for _,q,_ in rows})!=94 or {normalize(q) for q,_ in mix()} & {normalize(q) for _,q,_ in rows}:
        raise ValueError('question overlap')
    return sorted(rows,key=lambda r:priority.index(r[0]) if r[0] in priority else len(priority))


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['routed','portable'])
    for arg in ('tokenizer','binary','image'):
        p.add_argument(arg,type=Path)
    run(p.parse_args(),HERE,checks)
