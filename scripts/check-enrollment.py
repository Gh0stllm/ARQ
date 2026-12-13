"""Check saved enrollment events before accepting the ordinary hybrid slot test."""
import json
from pathlib import Path
import runpy
import sys
if not __debug__ or len(sys.argv)!=2:
    raise SystemExit('Pass a single staging log with Python assertions enabled')
events=[json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
def one(name):
    item,=(e for e in events if e['event']==name)
    return item
stress=one('intake_stress')
assert stress['unique']+stress['retries']+stress['malformed']==stress['requests']==1000
assert stress['unique']==32 and stress['retries']==775 and stress['malformed']==193
assert one('public_applications')['accepted']==2
assert one('queue_restored')['windows']==[5,9]
assert one('queue_restored')['unverified_waiting']==32
assert len(set(one('intake_rejections')['cases']))==6
rejected={e['test'] for e in events if e['event']=='rejected'}
assert {'second application under reserved operator ID','second seat under active operator ID',
        'operator proof omitted','operator proof altered','substituted applicant','two Category 5 votes',
        'duplicate Category 5 vote','stripped handoff','altered ML vote','retired voter'}<=rejected
print('Application intake, queue restart, duplicate operator and certificate checks passed.')
runpy.run_path(str(Path(__file__).with_name('check-hybrid-trial.py')))
