"""Isolated staging experiment. Keep one untrusted prediction per local worker.
Never prepare a signature, a height, a vote or a payment in advance.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager,ExitStack
from http.server import BaseHTTPRequestHandler,HTTPServer
from http.client import HTTPConnection
from threading import Thread
from time import monotonic,sleep
import json

def predict(port,path,request):
    start=monotonic()
    c=HTTPConnection('127.0.0.1',port,timeout=85)
    try:
        c.request('POST',path,json.dumps(request),{'Content-Type':'application/json'})
        r=c.getresponse()
        data=r.read(1<<20)
        if r.status!=200:raise ValueError('decoder failed')
        return data,monotonic()-start
    finally:c.close()

class Window:
    def __init__(self,seat,pool,execute=predict,head_start=0):
        self.head_start=head_start
        self.port=17500+seat
        self.execute=execute
        self.pool=pool
        self.pending=None
        self.stats=[]
    def prepare(self,spec,step):
        if step==1 and self.head_start:sleep(self.head_start)
        return self.execute(self.port,'/completion',spec)
    def compute(self,request):
        start=monotonic()
        # The worker is immutable for this instance. The key includes every
        # request byte after canonical JSON serialization, including options.
        key=json.dumps(request,sort_keys=True,allow_nan=False)
        pending,self.pending=self.pending,None
        match=pending is not None and pending[0]==key
        if match:
            _,step,task=pending
            data,elapsed=task.result(timeout=85)
        else:
            if pending is not None:pending[2].cancel()
            step=1
            data,elapsed=self.execute(self.port,'/completion',request)
        r=json.loads(data)
        ids=r['tokens']
        if (r['truncated'] or r['stop_type']!='limit' or
                len(ids)!=r['tokens_predicted'] or len(ids)!=request['n_predict']
                or any(type(t)!=int or t<0 for t in ids)):
            raise ValueError('invalid prediction')
        self.stats.append([step,match,elapsed,monotonic()-start])
        # This benchmark consists of six 20-token slices per request.
        if (step<6 and len(ids)==20 and request['cache_prompt'] is False and
                request['temperature']==0 and len(request['prompt'])+20<=319):
            spec=dict(request,prompt=request['prompt']+ids)
            self.pending=(json.dumps(spec,sort_keys=True,allow_nan=False),step+1,
                          self.pool.submit(self.prepare,spec,step))
        return data

def handler(window):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_POST(self):
            try:
                n=int(self.headers['Content-Length'])
                if not 0<n<65536:raise ValueError('input size')
                arg=json.loads(self.rfile.read(n))
                if self.path=='/completion':data=window.compute(arg)
                elif self.path in ('/tokenize','/detokenize'):
                    data=predict(window.port,self.path,arg)[0]
                else:raise ValueError('endpoint')
            except Exception:
                self.send_error(503)
                return
            self.send_response(200)
            self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    return Handler

@contextmanager
def windows(head_start):
    with ExitStack() as stack:
        windows=[]
        for seat in range(4):
            pool=stack.enter_context(ThreadPoolExecutor(max_workers=1))
            w=Window(seat,pool,head_start=head_start)
            srv=stack.enter_context(HTTPServer(('127.0.0.1',17400+seat),handler(w)))
            t=Thread(target=srv.serve_forever,args=(.05,),daemon=True)
            t.start()
            stack.callback(t.join)
            stack.callback(srv.shutdown)
            windows.append(w)
        yield windows

def run(i,root,phase):
    from pathlib import Path
    from pace import worker_source,questions
    from exercise import Trial,post,tokens,spec
    from trial import net,check_tip,MODEL,chain,parallel,log
    if not __debug__ or i not in (2,3):raise ValueError('isolated trial only')
    prior=json.loads(Path('prior.json').read_text())[i]
    height,delay={'overlap':(108,0),'priority':(126,1.55)}[phase]
    tip=check_tip()
    assert spec['index']==i and tip['root']==root and tip['height']==str(height)
    assert chain==prior['chain'] and MODEL==prior['sha256']
    assert tip['active']=='false' and not (net/str(height+1)).exists()
    log('original',idx=i,chain=chain,sha=MODEL,height=height,root=root,head_start=delay)
    original=worker_source(Path('workers.py').read_text())
    assert original.count('17400+i')==2
    Path('look_workers.py').write_text(original.replace('17400+i','17500+i'))
    from look_workers import workers
    with workers(),windows(delay) as seats:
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
            for _ in range(5):trial.measure('resume',20)
            assert len(trial.job)==120 and trial.tip['active']=='false'
            answers.append((trial.tip['request'],list(trial.job)))
        for j,(request,ids) in enumerate(answers):
            text=parallel(lambda seat:post(seat,'detokenize',dict(tokens=ids))['content'])
            assert len(set(text))==1
            log('answer',index=j,request=request,answer=text[0])
        log('work',seats=[s.stats for s in seats])
        log('committed',height=int(trial.tip['height']),root=trial.tip['root'],paid=trial.paid)
    # Original two-thread workers, no predictions, new model reconstruction.
    from workers import workers as cold
    with cold():
        trial.check()
        assert check_tip()==trial.tip and trial.paid==54
        log('verified',height=int(trial.tip['height']),root=trial.tip['root'],sha=MODEL)

if __name__=='__main__':
    import sys
    run(int(sys.argv[1]),sys.argv[2],sys.argv[3])
