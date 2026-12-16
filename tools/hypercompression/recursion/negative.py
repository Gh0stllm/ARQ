"""Check that an independently flipped bit in either signature fails native verification."""
import subprocess
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import ahp
import bundle2


def test(view,verifier,keys):
    h=100000
    raw=ahp.source(view,None,h,ahp.Counter())
    p,n,_=ahp.layout(raw,h)
    bundle2.verify_votes(h,raw,verifier,None,keys)
    for label,offset in [('ML-DSA-87',203),('SLH-DSA-SHAKE-256s',203+4627)]:
        bad=bytearray(raw)
        bad[p+offset] ^= 1
        try:
            bundle2.verify_votes(h,bytes(bad),verifier,None,keys)
        except subprocess.CalledProcessError as exc:
            if exc.returncode!=1:
                raise
            print(label,'tamper rejected')
        else:
            raise ValueError('invalid signature accepted')


if __name__=='__main__':
    test(*(Path(x).resolve() for x in sys.argv[1:]))
