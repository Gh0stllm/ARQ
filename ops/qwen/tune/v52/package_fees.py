"""Rehearse the reversed gas question and four other wallet and bridge checks."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from package import package
from evaluate import tests
CASES=('v4/unseen/b_gas','v5/check/w_native','v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem')


def prompts():
    return {file+'/'+key:q for file in ('v4/unseen','v5/check')
            for key,q,_ in tests(file+'.txt')}


if __name__=='__main__':
    package(*map(Path,sys.argv[1:]),questions=prompts(),cases=CASES)
