"""Run the two decoders in the same order with earlier failures first."""
import sys
import argparse
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'v53'))
from check_both import checks
from final_check import run

def prompts():
    priority=('v4/unseen/b_gas','new/smart','new/cut','new/wire','v3/holdout/w_balance','v3/holdout/b_release',
              'v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem')
    return sorted(checks(),key=lambda r:priority.index(r[0]) if r[0] in priority else len(priority))


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['routed','portable'])
    for arg in ('tokenizer','binary','image'):
        p.add_argument(arg,type=Path)
    run(p.parse_args(),HERE,prompts)
