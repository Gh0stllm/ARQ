"""Check raw answers, including fee direction. No keyword-only successes."""
import argparse
import json
import re
import sys
from pathlib import Path
from fees import HERE, correction, dataset, FACTS
from evaluate_fees import cases
from verify_outputs import load, review, require, sha, tokenizer
from verify_regular import verify


def check_gas(text):
    # Check both the assertion and the network. Seeing both assets is insufficient.
    patterns=((r'arq evm',r'(?:eth|arq|gh0st)'),(r'robinhood(?: chain)?',r'(?:w?gh0st|arq)'),
              (r'native arq',r'(?:w?gh0st|eth)'))
    for network,wrong in patterns:
        if re.search(r'\b'+network+r'\s+(?:transfers? )?(?:gas|fees?|network fees?|transaction fees?) (?:is paid in|are paid in|is|are|uses?|costs?) '+wrong+r'\b',text,re.I):
            return False
    return True


def inspect(folder,tokpath,checks,examples,training,tool=None,regular=None):
    e=folder/'evidence'
    m=json.loads((folder/'candidate/manifest.json').read_text())
    tok=tokenizer(tokpath)
    require(sha(folder/'candidate'/f'arq-gh0st-{folder.name}.safetensors')==m['checkpoint']==m['training'][-1]['sha256'],'checkpoint')
    require(sum(1 for _ in examples(tok))==m['examples'] and len(list(training()))==m['questions'],'training')
    runs={k:load(k,k,m['model'],checks(),tok,e) for k in ('routed','portable')}
    if tool is not None:
        runs['committee']=verify(e/'committee.jsonl',tool,folder,regular())
    decisions=json.loads((HERE.parent/'v51/review.json').read_text())
    additions=folder/'review.json'
    if additions.exists():
        extra=json.loads(additions.read_text())
        require(not set(decisions)&set(extra),'overlapping decision')
        decisions.update(extra)
    for rows in runs.values():
        for r in rows:
            if not check_gas(r['text']):
                raise ValueError(f"incorrect fee asset in {r['case']}")
    scores,unknown=review(runs,decisions)
    if unknown:
        raise ValueError(unknown)
    return scores


def main(folder=HERE,checks=cases,examples=dataset,training=correction,regular=None):
    p=argparse.ArgumentParser()
    p.add_argument('tokenizer',type=Path)
    if regular:
        p.add_argument('tool',type=Path)
    args=p.parse_args()
    scores=inspect(folder,args.tokenizer,checks,examples,training,getattr(args,'tool',None),regular)
    print(json.dumps(scores,indent=2))
    if any(r['correct']!=r['total'] for r in scores.values()):
        raise SystemExit('Candidate still has errors')


if __name__=='__main__':
    main()
