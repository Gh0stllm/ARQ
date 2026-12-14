"""Continuation on the two unmodified, four-seat staging model archives."""
import json,sys
from pathlib import Path
from trial import net,chain,MODEL,parallel,check_tip,log,audit
from exercise import Trial,post,tokens,spec
def worker_source(original):
    pattern="'-t','2','-tb','2'"
    if original.count(pattern)!=1:raise ValueError("unexpected runtime")
    return original.replace(pattern,"'-t','4','-tb','4'")

questions=[
    "Explain why the Moon has phases. Use simple words for a curious child.",
    "A block needs eight votes from twelve validators. Four are offline. Can the rest agree? Explain what changes when one more goes offline.",
    "Write a short story about two friends building a radio out of spare parts."
]

def run(i):
    Path('paced_workers.py').write_text(worker_source(Path('workers.py').read_text()))
    from paced_workers import workers
    record=json.loads(Path('prior.json').read_text())[i]
    prev=record['series']
    assert i in (2,3) and spec['index']==i
    assert chain==record['chain'] and MODEL==record['sha256']==spec['sha256']
    tip=check_tip()
    h=int(tip['height'])
    assert h==prev['height']==90 and tip['root']==prev['root'] and tip['active']=='false'
    assert not (net/str(h+1)).exists()
    log('original',idx=i,chain=chain,sha=MODEL,height=h,root=tip['root'])
    with workers():
        # Changing the worker thread count must reproduce the existing chain first.
        audit(h,tip['root'])
        inputs=[]
        for question in questions:
            p=parallel(lambda seat:tokens(seat,question))
            assert all(t==p[0] for t in p)
            inputs.append(p[0])
        trial=Trial()
        answers=[]
        for j,ids in enumerate(inputs):
            log('request',index=j,question=questions[j],ids=ids)
            trial.measure('open',20,ids,120)
            for _ in range(5):
                trial.measure('resume',20)
            assert len(trial.job)==120 and trial.tip['active']=='false'
            answers.append((trial.tip['request'],list(trial.job)))
        for j,(request,ids) in enumerate(answers):
            text=parallel(lambda seat:post(seat,'detokenize',dict(tokens=ids))['content'])
            assert len(set(text))==1
            log('answer',index=j,request=request,answer=text[0])
        log('committed',height=int(trial.tip['height']),root=trial.tip['root'],paid=trial.paid)
    # Reconstruct again and verify every height independently, with empty caches.
    with workers():
        trial.check()
        assert check_tip()==trial.tip and trial.paid==54
        log('verified',height=int(trial.tip['height']),root=trial.tip['root'],sha=MODEL)

if __name__=='__main__':
    if not __debug__:raise RuntimeError('assertions required')
    run(int(sys.argv[1]))
