"""No network. Check per-seat isolation and exact-request reuse."""
from concurrent.futures import ThreadPoolExecutor
import json
from ahead import Window

def example():
    return dict(prompt=[12,34],n_predict=20,cache_prompt=False,temperature=0,seed=42)

def main():
    def cpu(port,path,r):
        return json.dumps(dict(tokens=[port]*20,truncated=False,tokens_predicted=20,stop_type='limit')).encode(),.01
    with ThreadPoolExecutor(4) as pool:
        for seat in range(4):
            w=Window(seat,pool,cpu)
            r=example()
            for _ in range(6):
                t=json.loads(w.compute(r))['tokens']
                assert t==[17500+seat]*20
                r=dict(r,prompt=r['prompt']+t)
            assert w.pending is None and [r[1] for r in w.stats]==[False]+[True]*5
            for field,value in [('seed',7),('temperature',.1),('prompt',[42]),('cache_prompt',True)]:
                r=example()
                t=json.loads(w.compute(r))['tokens']
                r['prompt']+=t
                r[field]=value
                w.compute(r)
                assert not w.stats[-1][1]
            bad=Window(seat,pool,lambda *_:(b'{"tokens":[],"truncated":true}',0))
            try:bad.compute(example())
            except ValueError:pass
            else:raise AssertionError('accepted truncated result')
            assert bad.pending is None
    print('four independent windows, exact matches, mismatches and invalid output passed')
if __name__=='__main__':main()
