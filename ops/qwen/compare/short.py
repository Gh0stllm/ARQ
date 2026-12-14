"""Append a second, smaller request once to a completed disposable ledger."""
from exercise import Trial,workers,post,spec,parallel,log,tokens,check_tip,chain,MODEL
from trial import net
from pathlib import Path
import sys
if not __debug__ or len(sys.argv)!=2:raise ValueError('a checked parent root is required')
last=spec['parts']+7
tip=check_tip()
assert tip['root']==sys.argv[1] and tip['height']==str(last) and tip.get('active')=='false'
assert not (net/str(last+1)).exists()
question='Which is larger, 9.11 or 9.9? Reply with only the larger number.'
with workers():
    ids=parallel(lambda i:tokens(i,question))
    assert all(x==ids[0] for x in ids)
    log('prompt',question=question,ids=ids[0],parent=tip['root'])
    trial=Trial()
    trial.measure('open',4,ids[0],8)
    trial.measure('resume',4)
    assert len(trial.job)==8
    trial.check()
    answers=parallel(lambda i:post(i,'detokenize',dict(tokens=trial.job))['content'])
    assert len(set(answers))==1
    log('short',chain=chain,model=MODEL,height=int(trial.tip['height']),root=trial.tip['root'],
        tokens=8,answer=answers[0],request=trial.tip['request'])
