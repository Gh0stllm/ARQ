"""Build private disposable trial bundles using five fixed development probes."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from package import package
from evaluate import tests

CASES = ('guard_eth','alias','inbound','destroy','g_planet')

if __name__ == '__main__':
    questions = {key:q for key,q,_ in tests('v3/probes.txt')}
    package(*map(Path,sys.argv[1:]), questions=questions, cases=CASES)
