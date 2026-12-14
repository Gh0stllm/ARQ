"""Exercise v5 wallet and bridge failures on a fresh, isolated ledger."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from package import package
from evaluate import tests

CASES=('b_fee','w_native','w_safe','b_deposit','b_redeem')

if __name__=='__main__':
    questions={name:q for name,q,labels in tests('v5/check.txt')}
    package(*map(Path,sys.argv[1:]),questions=questions,cases=CASES)
