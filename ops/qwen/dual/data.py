"""Produce compact public supervised examples with a separate test split."""
import hashlib,json,re,runpy
from pathlib import Path
here=Path(__file__).resolve().parent
prior=here.parent/'tune'
def norm(q):return re.sub('[^a-z0-9]','',q.lower())
def dataset(i):
    brand,author=('Gemma 3 4B','Google') if i==2 else ('Phi-4 Mini','Microsoft')
    held=runpy.run_path(str(here.parent/'four/compare.py'))['cases']+json.loads((here/'check.json').read_text())
    reserved={norm(q) for _,q in held}
    rows={}
    def add(topic,q,a):
        key=norm(q)
        if key in reserved or key in rows:return
        assert q.strip() and a.strip() and all(x not in q+a for x in ('<|','<start','<end','0x','@'))
        rows[key]=(topic,q,a)
    for tag,q,a in runpy.run_path(str(prior/'corpus.py'))['pairs']():
        if tag in ('identity','origin','hosting','model'):
            if 'qwen' in q.lower():
                a="Qwen3 1.7B runs on ARQ. Public mode uses on-chain execution. Regular chat runs off-chain."
            elif tag=='identity' or tag=='model':
                a=f"I'm {brand}, adapted for ARQ and GH0ST on a staging network."
            elif tag=='origin':
                a=f"{author} developed {brand}. This version is tuned for ARQ and GH0ST."
            else:
                a="I'm an ARQ staging model. Only a confirmed inference transaction demonstrates an on-chain run."
        if tag in ('general','privacy','unknown','live','secret','recovery','smart','guardrails') or sum(t==tag for t,_,_ in rows.values())<5:
            add(tag,q,a)
    for line in (here/'extra.txt').read_text().splitlines():
        if not line:continue
        topic,answer,*questions=line.split('|')
        for q in questions:add(topic,q,answer)
    assert not set(rows)&reserved
    return list(rows.values())
if __name__=='__main__':
    print(json.dumps({i:dataset(i) for i in (2,3)},ensure_ascii=False,indent=1))
