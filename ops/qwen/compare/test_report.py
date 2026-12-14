"""Run with the private comparison logs to exercise failure paths."""
from pathlib import Path
import sys,json,tempfile
from report import digest,follow,leading,continuous

def rejected(action):
    try:action()
    except (ValueError,AssertionError):return
    raise AssertionError('inconsistent trial was accepted')

def check_fixture(base,i):
    fn=f'test{i}.jsonl'
    original=digest(base/fn,i)
    follow(base,i,original)
    continuous(base,i,original)
    with tempfile.TemporaryDirectory() as tmp:
        d=Path(tmp)
        for event,key,value in [('upload','payments',0),('upload','votes',3),('slot','count',5),
                               ('audit','roots',['00'*32]*4),('result','model','00'*32)]:
            rows=[json.loads(l) for l in (base/fn).read_text().splitlines()]
            next(r for r in rows if r['event']==event)[key]=value
            (d/fn).write_text(''.join(json.dumps(r)+'\n' for r in rows))
            rejected(lambda:digest(d/fn,i))
        short=f'short{i}.jsonl'
        rows=[json.loads(l) for l in (base/short).read_text().splitlines()]
        rows[1]['parent']='00'*32
        (d/short).write_text(''.join(json.dumps(r)+'\n' for r in rows))
        rejected(lambda:follow(d,i,original))
        series=f'series{i}.jsonl'
        rows=[json.loads(l) for l in (base/series).read_text().splitlines()]
        rows[5]['cursor']=rows[4]['cursor']
        (d/series).write_text(''.join(json.dumps(r)+'\n' for r in rows))
        rejected(lambda:continuous(d,i,original))
    print('Verified trial and rejected seven altered cases',i)

if __name__=='__main__':
    assert leading('fee','1.000000000') and not leading('fee','0.999999999')
    assert leading('seed','no. keep it private') and not leading('seed','nobody')
    assert not leading('wallet','https://wallet.arq.fyi.example.org')
    for i in sys.argv[2:]:check_fixture(Path(sys.argv[1]),int(i))
