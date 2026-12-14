"""Check the smart wallet and fee cases first, then evaluate the entire set."""
import argparse
from pathlib import Path
from recipients import HERE, cases, balanced, normalize
from final_check import run


def checks():
    data=cases()
    priority=('new/smart','v4/unseen/b_gas','new/watch','v5/check/w_native','v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem')
    if {normalize(q) for q,_ in balanced()} & {normalize(q) for _,q,_ in data}:
        raise ValueError('overlap')
    return sorted(data,key=lambda x:priority.index(x[0]) if x[0] in priority else len(priority))


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['routed','portable'])
    for arg in ('tokenizer','binary','image'):
        p.add_argument(arg,type=Path)
    run(p.parse_args(),HERE,checks)
