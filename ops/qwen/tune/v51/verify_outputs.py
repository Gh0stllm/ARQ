"""Check full unmodified outputs. Exact reviewed responses pass automatically.
All other outputs need an explicit decision tied to the text digest.
"""
import argparse
import json
import hashlib
from compare import HERE, chat, FACTS, suite, tokenizer, prompt, END, sha
from data import rows, dataset
from verify_regular import verify
from format_wallet import format_regular,compact_question,recipient_question
from final_check import questions

E=HERE/'evidence'


def require(enabled,message):
    if not enabled:
        raise ValueError(message)


def load(name,mode,image,expected,tok,folder=E):
    records=list(map(json.loads,(folder/(name+'.jsonl')).read_text().splitlines()))
    for row,(case,q,topic) in zip(records,expected,strict=True):
        require((row['case'],row['question'],row['topic'])==(case,q,topic),case)
        require(row['model']==image and row['mode']==mode and row['text'].strip(),case)
        if mode in ('regular','routed'):
            formatter=chat.format_chat if mode=='regular' else format_regular
            if mode=='routed':
                use=recipient_question if name=='recipient-only' else compact_question
                require(row['compact']==use([q]),case)
                if not use([q]):
                    formatter=chat.format_chat
            require(row['prompt']==formatter([q]) and 0<row['count']<=128,case)
        else:
            ids=row['output']
            require(row['input']==prompt(tok,q) and 0<len(ids)<=120,case)
            require(len(ids)==120 or ids[-1] in END,case)
            decoded=ids[:-1] if ids[-1] in END else ids
            require(all(type(t) is int and 0<=t<151936 and t not in END for t in decoded),case)
            require(tok.decode(decoded,skip_special_tokens=False)==row['text'],case)
    return records


def readout(path, tool=None):
    m=json.loads((HERE/'candidate/manifest.json').read_text())
    tok=tokenizer(path)
    require(sha(HERE/'candidate/arq-gh0st-v51.safetensors')==m['checkpoint']==m['training'][-1]['sha256'],'adapter')
    require(sum(1 for _ in rows())==m['questions'] and sum(1 for _ in dataset(tok))==m['examples'],'training counts')
    base=json.loads((HERE.parent/'v5/candidate/manifest.json').read_text())['model']
    cases=suite()
    runs={}
    for mode in ('regular','portable'):
        runs['v5-'+mode]=load('v5-'+mode,mode,base,cases[:16],tok)
        runs[mode]=load(mode,mode,m['model'],cases,tok)
    runs['routed']=load('routed','routed',m['model'],cases,tok)
    runs['recipient-only']=load('recipient-only','routed',m['model'],cases,tok)
    for mode in ('routed','portable'):
        runs[mode]+=load('final-'+mode,mode,m['model'],list(questions()),tok)
    if tool:
        runs['committee']=verify(E/'committee.jsonl',tool)
    return runs


def review(runs,decisions):
    scores={}
    missing={}
    for name,records in runs.items():
        for row in records:
            cohort=row['case'].split('/')[0] if row['case'].startswith(('new/','final/')) else 'regression'
            outcome=scores.setdefault(name+'/'+cohort,{'correct':0,'total':0,'failures':[]})
            outcome['total']+=1
            if row['text'].strip()==FACTS.get(row['topic']):
                outcome['correct']+=1
                continue
            key=row['case']+'/'+hashlib.sha256(row['text'].encode()).hexdigest()
            verdict=decisions.get(key)
            if not verdict:
                missing[key]=row['text']
            elif verdict['reason'].strip() and type(verdict['pass']) is bool:
                if verdict['pass']:
                    outcome['correct']+=1
                else:
                    outcome['failures'].append(row['case'])
            else:
                raise ValueError(key)
    return scores,missing


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('tokenizer')
    p.add_argument('tool')
    a=p.parse_args()
    result,missing=review(readout(a.tokenizer,a.tool),json.loads((HERE/'review.json').read_text()))
    print(json.dumps(result,indent=2))
    if missing:
        raise SystemExit('Review incomplete')
    if any(item['failures'] for key,item in result.items() if key.split('/')[0] in ('routed','portable','committee')):
        raise SystemExit('Candidate still has errors')
