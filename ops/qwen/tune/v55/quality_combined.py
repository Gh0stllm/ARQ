"""Verify blended weights, both raw local decoders and the full test committee."""
from pathlib import Path
import argparse
import json
import tempfile
from test_candidate import HERE,prompts
from regular_combined import selected
from blend import blend
from quality import check_gas,require,load,review,sha,tokenizer,verify


def validate(path,tool):
    evidence=HERE/'evidence'
    pin=json.loads((HERE/'candidate/manifest.json').read_text())
    with tempfile.TemporaryDirectory() as d:
        output=Path(d)/'blend.safetensors'
        require(blend(output)==pin['parents'],'adapter weights')
        require(sha(output)==pin['checkpoint']==sha(HERE/'candidate/arq-gh0st-v55.safetensors'),'adapter')
    tok=tokenizer(path)
    cases=prompts()
    checks=selected()
    require(len(checks)==32 and len(cases)==82,'suite size')
    runs={k:load(k,k,pin['model'],cases,tok,evidence) for k in ('routed','portable')}
    runs['committee']=verify(evidence/'committee.jsonl',tool,HERE,checks)
    decisions=json.loads((HERE.parent/'v51/review.json').read_text())
    if (HERE/'review.json').is_file():
        extra=json.loads((HERE/'review.json').read_text())
        require(not set(decisions)&set(extra),'overlapping review')
        decisions.update(extra)
    for name,records in runs.items():
        for row in records:
            require(check_gas(row['text']),name+' fee reversal '+row['case'])
    scores,unknown=review(runs,decisions)
    require(not unknown,unknown)
    return scores


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tokenizer',type=Path)
    parser.add_argument('tool',type=Path)
    args=parser.parse_args()
    scores=validate(args.tokenizer,args.tool)
    print(json.dumps(scores,indent=2))
    if any(r['correct']!=r['total'] for r in scores.values()):
        raise SystemExit('Candidate still has errors')
