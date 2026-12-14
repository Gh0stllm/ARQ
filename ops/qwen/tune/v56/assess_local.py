"""Validate only the local prefix preserved when this experiment was rejected."""
import argparse
import json
from check_mixed import HERE, checks
from quality import load, require, review, sha, tokenizer


def assess(path):
    pin=json.loads((HERE/'candidate/manifest.json').read_text())
    require(sha(HERE/'candidate/arq-gh0st-v56.safetensors')==pin['checkpoint'],'checkpoint')
    tok=tokenizer(path)
    runs={k:load(k,k,pin['model'],checks()[:n],tok,HERE/'evidence') for k,n in [('portable',11),('routed',31)]}
    results,unknown=review(runs,json.loads((HERE.parent/'v51/review.json').read_text())|
                           json.loads((HERE/'review.json').read_text()))
    require(not unknown,unknown)
    return results


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tokenizer')
    print(json.dumps(assess(parser.parse_args().tokenizer),indent=2))
    raise SystemExit('Incomplete trial, rejected')
