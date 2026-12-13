"""Construct a public example using only the archived synthetic Q&A and the staging log."""
import base64
import json
import sys
from pathlib import Path

repo=Path(__file__).resolve().parents[3]
qwen=repo/'ops/qwen'
sys.path[:0]=[str(qwen),str(qwen/'anchor')]
import layer
import merkle


def encode(file):
    return base64.b64encode(file.read_bytes()).decode('ascii')


def sample():
    folder=qwen/'evidence'
    receipt=json.loads((folder/'receipts.jsonl').read_bytes().splitlines()[0])
    req=layer.request((folder/'session.txt').read_text().strip(),0,'00'*32,receipt['question'],64)
    req["model_sha256"] = layer.ORIGINAL  # archived staging transcript
    record=dict(request=req,result=receipt['result'],root=receipt['root'],certificate=encode(folder/'0.cert'),
                keys=[encode(folder/'public'/f'{i}.pub') for i in range(4)])
    roots=merkle.inputs()
    payload,levels=merkle.tree(roots)
    rows=[json.loads(line) for line in (qwen/'anchor/shared/trial.jsonl').read_bytes().splitlines()]
    b=next(r for r in rows if r['event']=='block' and r['height']==6)
    if b['payload']!=payload.hex() or receipt['root']!=roots[0].hex():
        raise ValueError('Staging commitment changed')
    return dict(record=record,proof=dict(height=6,count=len(roots),index=0,
                siblings=[r.hex() for r in merkle.path(levels,0)]),expected=b['payload'])


if __name__=='__main__':
    print(json.dumps(sample(),separators=(',',':')))
