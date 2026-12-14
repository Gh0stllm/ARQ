"""Staging-only regular Qwen run. Requires a disposable unit with private networking."""
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import os
import secrets
import sys
import time

import chat
import knowledge
from format_wallet import format_regular
import layer


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def emit(**record):
    print(json.dumps(record,separators=(',',':')),flush=True)


def main():
    work=Path.cwd()
    if (not __debug__ or os.geteuid()==0 or not work.name.startswith('arq-qexec-')
        or not (work/'net/fixture.json').is_file()
        or not os.environ.get('STATE_DIRECTORY') or not Path(os.environ['STATE_DIRECTORY']).samefile(work)):
        raise RuntimeError('requires the isolated trial unit')
    spec=json.loads((work/'regular/spec.json').read_text())
    model=work/'restored.gguf'
    if (digest(model)!=spec['model'] or spec['model'] in (layer.MODEL,layer.ORIGINAL)
        or json.loads((work/'net/fixture.json').read_text())['chain']!=spec['chain']):
        raise ValueError('unexpected ledger or model')
    # Only this Python process sees the candidate pin. The service on the host is untouched.
    layer.MODEL=spec['model']
    base=Path('/opt/arq-qwen')
    layer.ROOT=base/'ops/qwen'
    layer.TOOL=layer.ROOT/'ai-certificate'
    os.environ['QWEN_PUBLIC']='1'
    with TemporaryDirectory() as path,ExitStack() as stack:
        tmp=Path(path)
        (tmp/'model-v2.gguf').symlink_to(model)
        for item in ('deps','runtime.tgz','runtime'):
            (tmp/item).symlink_to(base/item)
        c=layer.Committee(stack,tmp,tmp,tmp/'public')
        emit(event='roster',model=layer.MODEL,runtime=layer.RUNTIME,chain=spec['chain'],
             keys=[(c.public/f'{s}.pub').read_bytes().hex() for s in layer.SEATS])
        for key,question in spec['questions']:
            turns=chat.prepare([question])
            formatted=format_regular(turns)
            count=len(layer.post(0,'/tokenize',dict(content=formatted,add_special=True,parse_special=True))['tokens'])
            if count>880:
                raise ValueError('prompt exceeds service limit')
            req=dict(session=c.session,index=c.index,parent=c.parent,prompt=formatted,
                     model_sha256=layer.MODEL,runtime_sha256=layer.RUNTIME,parameters=layer.PARAMS,
                     sources=knowledge.reference(turns)[1],nonce=secrets.token_hex(32),
                     anchor=spec['anchor'])
            begin=time.monotonic()
            result,cert,root=c.certify(req)
            emit(event='answer',case=key,request=req,result=result,root=root,
                 seconds=time.monotonic()-begin,certificate=cert.hex())
            c.parent=root
            c.index+=1


if __name__=='__main__':
    main()
