"""Maintain a continuous five-second schedule across different signed requests."""
import http.client
import json
from trial import clock,log,meta,chain,MODEL
from stress import Trial
from workers import workers

QUESTIONS=[
    'List the first five prime numbers.',
    'What makes ice float?',
    'Write a poem about rain.',
    'Explain a solar eclipse.',
    'What does a validator do?',
]
def tokens(question):
    text=f'<|im_start|>user\n{question}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
    c=http.client.HTTPConnection('127.0.0.1',17400,timeout=4)
    try:
        c.request('POST','/tokenize',json.dumps(dict(content=text,add_special=False,parse_special=True)),
                  {'Content-Type':'application/json'})
        r=c.getresponse()
        assert r.status==200
        result=json.loads(r.read())['tokens']
        assert 1<=len(result)<=30 and all(type(i) is int for i in result)
        return result
    finally:c.close()

def main(initial_budget=32):
    assert initial_budget in (24,32)
    trial=Trial()
    assert trial.tip['parts']=='34' and trial.tip['active']=='false'
    log('start',budget=initial_budget,height=int(trial.tip['height']),chain=chain,model=MODEL)
    with workers():
        prompts=[tokens(q) for q in QUESTIONS]
        log('workload',lengths=list(map(len,prompts)),prompts=prompts)
        budget=initial_budget
        # Charge prompt positions against the opening slot. Leave time for four signatures.
        for i,prompt in enumerate(prompts):
            # Do not open a new job that exceeds the reduced slot budget.
            if len(prompt)>=budget:
                log('deferred',index=i,budget=budget)
                trial.measure('payments')
                continue
            first=budget-len(prompt)
            limit=first+6*budget
            remaining=limit
            while remaining:
                opening=remaining==limit
                count=first if opening else min(remaining,budget)
                t=trial.measure('prefill' if opening else 'continue',count,
                                prompt if opening else None,limit if opening else None)
                remaining-=count
                if t>4.65:
                    budget=max(8,budget-4)
            assert trial.tip['active']=='false'
            log('job',index=i,count=limit,request=trial.tip['request'],budget=budget)
    with workers():
        trial.check()
    log('complete',height=int(trial.tip['height']),root=trial.tip['root'],payments=trial.paid,
        generated=sum(r['count'] for r in trial.samples),slots=len(trial.samples),
        late=sum(r['seconds']>=5 for r in trial.samples))
