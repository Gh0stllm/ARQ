"""Small regression check on earlier non-wallet prompts. Review full outputs separately."""
from check_wallet import HERE,run
from evaluate import tests
from quality import tokenizer,load
from pathlib import Path
import argparse,json


def selected():
    cases=[('core/'+key,q,'core') for key,q,_ in tests('testset.txt')
            if key in ('mode','privacy','execution','quorum','security','blocktime')]
    cases.extend(('general/'+key,q,'general') for key,q,_ in tests('v5/check.txt') if key.startswith('g_'))
    if len(cases)!=12:
        raise ValueError('unexpected suite')
    return cases


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['routed','portable','review'])
    p.add_argument('tokenizer',type=Path)
    p.add_argument('binary',type=Path,nargs='?')
    p.add_argument('image',type=Path,nargs='?')
    args=p.parse_args()
    if args.mode=='review':
        digest=json.loads((HERE/'candidate/manifest.json').read_text())['model']
        for mode in ('routed','portable'):
            for r in load('retention-'+mode,mode,digest,selected(),tokenizer(args.tokenizer),HERE/'evidence'):
                print(mode,r['case'],r['text'])
    else:
        run(args,HERE,selected)
