"""Check the test-only roster, signatures and consecutive request chain offline."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from compare import HERE, suite, chat, layer
import knowledge
from format_wallet import format_regular


def require(condition):
    if not condition:
        raise ValueError('regular evidence mismatch')


def verify(file,tool,folder=HERE,checks=None):
    rows=[json.loads(s) for s in file.read_text().splitlines()]
    blocks=list(map(json.loads,(file.parent/'regular-guard.jsonl').read_text().splitlines()))
    require(len(blocks)>=2)
    for i,b in enumerate(blocks):
        require(b['height']==blocks[0]['height']+i and b['votes']==4)
        require(4.5<=b['interval']<=5.5 and 0<=b['lag']<4.85 and 0<b['gap']<7)
    certificates=(file.parent/'regular-certificates.bin').read_bytes()
    offset=0
    roster=rows[0]
    expected=json.loads((folder/'candidate/manifest.json').read_text())['model']
    archive=json.loads((folder/'evidence/public.json').read_text())
    report=json.loads((folder/'evidence/report.json').read_text())
    tip=json.loads((folder/'evidence/slots.jsonl').read_text().splitlines()[-1])
    require(roster['event']=='roster' and roster['model']==expected==report['model'])
    require(tip['event']=='complete' and tip['root']==report['root'])
    require(roster['runtime']==layer.RUNTIME and roster['chain']==archive['chain'])
    require(len(roster['keys'])==len(set(roster['keys']))==4)
    layer.TOOL=Path(tool).resolve()
    results=[]
    with TemporaryDirectory() as tmp:
        for i,key in enumerate(roster['keys']):
            (Path(tmp)/f'{i}.pub').write_bytes(bytes.fromhex(key))
        parent='00'*32
        nonce=set()
        session=rows[1]['request']['session']
        for index,(row,(key,q,topic)) in enumerate(zip(rows[1:],(suite()[:28] if checks is None else checks),strict=True)):
            req,res=row['request'],row['result']
            length=row['certificate_bytes']
            require(type(length) is int and 0<length<=len(certificates)-offset)
            cert=certificates[offset:offset+length]
            offset+=length
            require(row['event']=='answer' and row['case']==key and row['seconds']>0)
            require(req['session']==session and req['parent']==parent and req['index']==index)
            require(req['nonce'] not in nonce and len(bytes.fromhex(req['nonce']))==32)
            nonce.add(req['nonce'])
            require(req['prompt']==format_regular([q]) and req['model_sha256']==expected)
            require(req['runtime_sha256']==layer.RUNTIME and req['parameters']==layer.PARAMS)
            require(layer.canonical(req['sources'])==layer.canonical(knowledge.reference([q])[1]))
            require(req['anchor']==dict(root=tip['root'],height=tip['height'],archive=expected))
            require(0<res['tokens']<=128 and res['text'].strip() and res['stop'] in ('eos','word','limit'))
            parent=layer.check(Path(tmp),req,res,cert)
            require(parent==row['root'])
            if index==0:
                for damaged in [cert[:-1],cert[:-1]+bytes([cert[-1]^1])]:
                    try:
                        layer.check(Path(tmp),req,res,damaged)
                    except (ValueError,subprocess.CalledProcessError):
                        continue
                    raise ValueError('accepted a broken certificate')
                try:
                    layer.check(Path(tmp),req,dict(res,text=res['text']+'!'),cert)
                except ValueError:
                    pass
                else:
                    raise ValueError('accepted altered answer')
            results.append(dict(case=key,text=res['text'],topic=topic,seconds=row['seconds']))
    require(len(certificates)==offset)
    return results


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tool',type=Path)
    args=parser.parse_args()
    data=verify(HERE/'evidence'/'committee.jsonl',args.tool)
    print(len(data),'regular test answers verified against four test keys, final answer',
          hashlib.sha256(data[-1]['text'].encode()).hexdigest())
