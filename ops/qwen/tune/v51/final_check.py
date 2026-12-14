"""Follow-up questions selected after the staging formatter was frozen."""
import argparse
import json
import subprocess
from pathlib import Path
from compare import HERE, sha, suite, prompt, tokenizer, server, layer, END
from data import normalize,rows,FACTS
from format_wallet import format_regular,compact_question


def questions():
    reserved={normalize(q) for _,q,_ in suite()+list(rows())}
    for line in (HERE/'final.txt').read_text().splitlines():
        key,q,topic=line.split('|')
        if normalize(q) in reserved or topic not in FACTS:
            raise ValueError(key)
        reserved.add(normalize(q))
        yield 'final/'+key,q,topic


def run(args,folder=HERE,checks=questions):
    digest=sha(args.image)
    if digest!=json.loads((folder/'candidate/manifest.json').read_text())['model']:
        raise ValueError('unexpected model')
    tok=tokenizer(args.tokenizer)
    cases=list(checks())
    def save(key,q,topic,text,**kw):
        print(json.dumps(dict(case=key,question=q,topic=topic,text=text,model=digest,mode=args.mode,**kw)),flush=True)
    if args.mode=='routed':
        with server(args.binary,args.image) as post:
            for key,q,topic in cases:
                text=format_regular([q])
                r=post(dict(layer.PARAMS,prompt=text))
                save(key,q,topic,r['content'],prompt=text,count=r['tokens_predicted'],compact=compact_question([q]))
    else:
        with subprocess.Popen([args.binary,args.image,'1'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as p:
            for key,q,topic in cases:
                ids=prompt(tok,q)
                print(120,*ids,file=p.stdin,flush=True)
                output=json.loads(p.stdout.readline())['tokens']
                i=next((i for i,t in enumerate(output) if t in END),len(output))
                save(key,q,topic,tok.decode(output[:i],skip_special_tokens=False),input=ids,output=output[:i+1])
            p.stdin.close()
            if p.wait()!=0:
                raise RuntimeError('decoder failed')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=('routed','portable'))
    for name in ('tokenizer','binary','image'):
        p.add_argument(name,type=Path)
    run(p.parse_args())
