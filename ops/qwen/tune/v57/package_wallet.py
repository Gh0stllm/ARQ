"""Run the five high-risk cases against the same cold-replayed ledger."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from package import package
from evaluate import tests
CASES=('new/smart','v4/unseen/b_gas','v3/holdout/w_balance','heldout/rh','v3/holdout/b_release')


def prompts():
    return {prefix+'/'+key:q for prefix,file in [('heldout','v55/holdout'),('new','v51/check'),('v4/unseen','v4/unseen'),('v3/holdout','v3/holdout')]
            for key,q,_ in tests(file+'.txt')}


if __name__=='__main__':
    package(*map(Path,sys.argv[1:]),questions=prompts(),cases=CASES)
