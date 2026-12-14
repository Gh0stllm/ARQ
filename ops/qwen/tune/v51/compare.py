"""Evaluate the same questions in both actual templates. Store the unedited responses."""
import argparse
import json
from pathlib import Path
import subprocess
from data import HERE, FACTS, chat, rows, normalize
from corpus import prompt, tokenizer
from evaluate import tests
from image import sha
from check_answers import END
from v4.regular import server,layer

SETS={
    'v5/check': 'route route route gas gas pending alias alias size secret',
    'v3/probes': 'guard guard alias alias size secret route route route route gas gas',
    'v3/holdout': 'guard guard alias alias size secret secret balance route route route route route gas gas pending',
    'v4/unseen': 'size size guard alias route route gas alias'
}


def suite():
    cases=[('new/'+key,q,labels[0]) for key,q,labels in tests('v51/check.txt')]
    for name,labels in SETS.items():
        source=list(tests(name+'.txt'))
        for (key,q,_),expected in zip(source,labels.split()):
            cases.append((name+'/'+key,q,expected))
    trained={normalize(q) for _,q,_ in rows()}
    if len(cases)!=62 or len({normalize(q) for _,q,_ in cases}|trained)!=len(trained)+len(cases):
        raise ValueError('missing checks or overlap')
    return cases


def ask(args):
    tok=tokenizer(args.tokenizer)
    model=sha(args.image)
    manifest=json.loads((HERE.parent/args.version/'candidate/manifest.json').read_text())
    if model!=manifest['model']:
        raise ValueError('wrong image')
    questions=suite()
    if args.version=='v5':
        questions=questions[:16]
    def record(key,q,topic,text,**evidence):
        print(json.dumps(dict(case=key,question=q,topic=topic,model=model,mode=args.mode,
                              text=text,**evidence),ensure_ascii=False),flush=True)
    if args.mode=='regular':
        with server(args.binary,args.image) as post:
            for key,q,topic in questions:
                formatted=chat.format_chat([q])
                result=post(dict(layer.PARAMS,prompt=formatted))
                record(key,q,topic,result['content'],prompt=formatted,count=result['tokens_predicted'])
    else:
        with subprocess.Popen([args.binary,args.image,'1'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as p:
            for key,q,topic in questions:
                ids=prompt(tok,q)
                print(120,*ids,file=p.stdin,flush=True)
                tokens=json.loads(p.stdout.readline())['tokens']
                end=next((i for i,t in enumerate(tokens) if t in END),len(tokens))
                text=tok.decode(tokens[:end],skip_special_tokens=False)
                record(key,q,topic,text,input=ids,output=tokens[:end+1])
            p.stdin.close()
            if p.wait()!=0:
                raise RuntimeError('decoder stopped abnormally')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('version',choices=('v5','v51'))
    parser.add_argument('mode',choices=('regular','portable'))
    for k in ('tokenizer','binary','image'):
        parser.add_argument(k,type=Path)
    ask(parser.parse_args())
