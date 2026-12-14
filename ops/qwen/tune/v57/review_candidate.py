"""Read-only combined release review. No signing, deployment or network access."""
import argparse
import hashlib
import json
from pathlib import Path
from retention import HERE, selected, load, tokenizer
from check_wallet import checks
from v57.regular_wallet import selected as committee
from balances import dataset, samples
from quality import inspect,require
from verify_fresh import assess
from check_trial import check


def retention(tokenizer_path):
    digest=json.loads((HERE/'candidate/manifest.json').read_text())['model']
    decisions=json.loads((HERE/'retention-review.json').read_text())
    tok=tokenizer(tokenizer_path)
    scores={}
    for mode in ('routed','portable'):
        data=load('retention-'+mode,mode,digest,selected(),tok,HERE/'evidence')
        for record in data:
            key=mode+'/'+record['case']
            outcome=decisions.pop(key)
            require(type(outcome['pass']) is bool and outcome['reason'].strip(),key)
            require(outcome['sha256']==hashlib.sha256(record['text'].encode()).hexdigest(),key)
            bucket=scores.setdefault(key.rsplit('/',1)[0],dict(correct=0,total=0,failures=[]))
            bucket['total']+=1
            if outcome['pass']:
                bucket['correct']+=1
            else:
                bucket['failures'].append(record['case'])
    require(not decisions,'unexpected review entries')
    return scores


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('tokenizer',type=Path)
    p.add_argument('tool',type=Path)
    args=p.parse_args()
    trial=check('v57')
    require(trial['archive']['missed']==trial['inference']['missed']==0,'late staging blocks')
    scores=dict(wallet=inspect(HERE,args.tokenizer,checks,dataset,samples,args.tool,committee),
                fresh=assess(args.tokenizer),retention=retention(args.tokenizer))
    rejected=any(s['correct']!=s['total'] for suite in scores.values() for s in suite.values())
    print(json.dumps(dict(scores=scores,rejected=rejected),indent=2))
    if rejected:
        raise SystemExit('Rejected by answer review')
