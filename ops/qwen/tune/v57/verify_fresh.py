"""Evaluate the fresh wording separately. Even a correct card never scores as an answer."""
from pathlib import Path
import argparse
import json
from fresh_check import new_cases,HERE
from quality import load, review, tokenizer, require


def assess(path):
    model=json.loads((HERE/'candidate/manifest.json').read_text())['model']
    tok=tokenizer(path)
    tests=list(new_cases())
    require(len(tests)==8,'holdout size')
    runs={mode:load('fresh-'+mode,mode,model,tests,tok,HERE/'evidence') for mode in ['routed','portable']}
    results,unknown=review(runs,json.loads((HERE/'review.json').read_text()))
    require(not unknown,unknown)
    return {key.split('/')[0]:value for key,value in results.items()}


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tokenizer',type=Path)
    scores=assess(parser.parse_args().tokenizer)
    print(json.dumps(scores,indent=2))
    if any(v['failures'] for v in scores.values()):
        raise SystemExit('Held-out answer failed')
