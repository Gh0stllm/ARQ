"""Time full, independent validator transitions. Separate diagnostic answers from certified runs."""
from pathlib import Path
from trial import log,check_tip,upload,parallel,chain,MODEL,clock
from stress import Trial,negative
from workers import workers
from questions import cases
import http.client,json
spec=json.loads(Path('model.json').read_text())
question='A quorum needs 8 of 12 votes. Four validators stop. Can the other validators still reach quorum? Explain briefly.'

def post(seat,action,data):
    c=http.client.HTTPConnection('127.0.0.1',17400+seat,timeout=100)
    try:
        c.request('POST','/'+action,json.dumps(data),{'Content-Type':'application/json'})
        r=c.getresponse()
        if r.status!=200:raise ValueError((action,r.status,r.read(200)))
        return json.loads(r.read(131072))
    finally:c.close()

def tokens(i,text):
    idx=spec['index']
    if idx==2:
        prompt='<bos><start_of_turn>user\n'+text+'<end_of_turn>\n<start_of_turn>model\n'
    elif idx==3:
        prompt='<|user|>'+text+'<|end|><|assistant|>'
    else:
        prompt='<|im_start|>user\n'+text+'<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
    ids=post(i,'tokenize',dict(content=prompt,parse_special=True,add_special=False))['tokens']
    assert 0<len(ids)<=80 and all(0<=x<spec['vocab'] for x in ids)
    return ids

def quality(i):
    for label,text in cases[i::4]:
        ids=tokens(i,text)
        r=post(i,'completion',dict(prompt=ids,n_predict=40,temperature=0,top_k=1,repeat_penalty=1,seed=42,
                                   stream=False,cache_prompt=False))
        log('local',case=label,answer=r['content'],stop=r['stop_type'],timing=r['timings'])

def exercise():
    trial=Trial()
    assert trial.tip['parts']==str(spec['parts'])
    with workers():
        ids=parallel(lambda i:tokens(i,question))
        assert all(x==ids[0] for x in ids)
        log('prompt',question=question,ids=ids[0])
        trial.measure('open',20,ids[0],40)
        negative(trial)
        trial.measure('payment-only')
    with workers():
        trial.reset()
        assert check_tip()==trial.tip
        trial.measure('resume',20)
        assert len(trial.job)==40
        trial.check()
        answers=parallel(lambda i:post(i,'detokenize',dict(tokens=trial.job))['content'])
        assert len(set(answers))==1
        answer=answers[0]
        for marker in ('<|im_end|>','<|endoftext|>','<end_of_turn>','<|end|>','<eos>'):
            answer=answer.split(marker,1)[0]
        log('result',chain=chain,model=MODEL,height=int(trial.tip['height']),root=trial.tip['root'],
            answer=answer,tokens=len(trial.job),request=trial.tip['request'],
            max_slot_seconds=max(r['seconds'] for r in trial.samples))
        parallel(quality)
        log('done',name=spec['name'])
if __name__=='__main__':
    upload()
    exercise()
