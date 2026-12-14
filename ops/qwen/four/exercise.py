"""Run inside the disposable private network only."""
import http.client
import json
from trial import log,check_tip,upload,parallel,chain,MODEL
from stress import Trial,negative
from workers import workers

def post(seat,action,data):
    conn=http.client.HTTPConnection('127.0.0.1',17400+seat,timeout=8)
    try:
        conn.request('POST','/'+action,json.dumps(data),{'Content-Type':'application/json'})
        res=conn.getresponse()
        assert res.status==200
        return json.loads(res.read(32768))
    finally:
        conn.close()

question='A quorum needs 8 of 12 votes. Four validators stop. Can the other validators still reach quorum? Explain briefly.'
def run():
    upload()
    trial=Trial()
    assert trial.tip['parts']=='50'
    with workers():
        text='<|im_start|>user\n'+question+'<|im_end|>\n<|im_start|>assistant\n'
        ids=parallel(lambda i:post(i,'tokenize',dict(content=text,add_special=False,parse_special=True))['tokens'])
        assert all(x==ids[0] for x in ids)
        log('prompt',question=question,ids=ids[0])
        trial.measure('open',20,ids[0],60)
        negative(trial)
        trial.measure('payment-only')
    with workers():
        trial.reset()
        assert check_tip()==trial.tip
        trial.finish(20,'resume')
        assert len(trial.job)==60
        trial.check()
        end=next((i for i,n in enumerate(trial.job) if n in (151643,151645)),len(trial.job))
        answers=parallel(lambda i:post(i,'detokenize',dict(tokens=trial.job[:end]))['content'])
        assert len(set(answers))==1
        log('result',chain=chain,model=MODEL,height=int(trial.tip['height']),root=trial.tip['root'],
            answer=answers[0],tokens=len(trial.job),request=trial.tip['request'],
            max_slot_seconds=max(r['seconds'] for r in trial.samples))
if __name__=='__main__':run()
