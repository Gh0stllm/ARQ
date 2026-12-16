"""Check the 200 public batch commitments against the Helix Genesis manifest."""
import hashlib,json
from pathlib import Path
d=Path(__file__).resolve().parent
report=json.loads((d/'manifest.json').read_text())
batches=json.loads((d/'source-batches.json').read_text())
def check(x):
    if not x:raise ValueError('inconsistent evidence')
check(len(batches)==200)
fold=hashlib.sha256()
size=0
for i,x in enumerate(batches):
    check(x['first']==500*i+1 and x['last']==500*(i+1))
    digest=bytes.fromhex(x['digest'])
    check(len(digest)==32 and x['bytes']>0)
    fold.update(digest)
    size+=x['bytes']
check(size==report['bytes']==25672510034)
check(fold.hexdigest()==report['sourceFold']=='ce5721d818af504b9ddb20c3795184febd8ccf9de90210ba72988462045e9dfc')
check(report['first']==1 and report['last']==100000)
print('200 batch commitments match. Raw data needed to replay the archive.')
