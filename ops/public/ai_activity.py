"""Anonymous execution-layer events. No prompt, user or shared conversation ID."""
import hashlib
import os
from pathlib import Path
import re
import secrets
import tempfile

MODELS = ('gemma','phi','qwen','huihui','dolphin','glm','glm-open','opus-distill','kimi-distill','gpt-distill')
META = Path('/var/lib/arq-qwen-receipts/events')
HEX = re.compile('[0-9a-f]{64}')
DOMAIN = b'ARQ_ACTIVITY_V1\0'


def commitment(event):
    model,phase,value = event['model'],event['phase'],event['value']
    if (set(event)!={'model','phase','value'} or model not in MODELS or
        phase not in ('prompt','reply') or not HEX.fullmatch(value)):
        raise ValueError('invalid event')
    return hashlib.sha256(DOMAIN+model.encode()+b'\0'+phase.encode()+b'\0'+bytes.fromhex(value)).hexdigest()


def make(model, answer=None):
    nonce=secrets.token_bytes(32)
    if answer is None:
        event=dict(model=model,phase='prompt',value=nonce.hex())
    else:
        if not answer.strip():raise ValueError('empty reply')
        value=hashlib.sha256(b'ARQ_REPLY_V1\0'+nonce+answer.strip().encode()).hexdigest()
        event=dict(model=model,phase='reply',value=value)
    client=dict(id=commitment(event))
    if answer is not None:client['nonce']=nonce.hex()
    return event,client


def store(event):
    import qwen_live
    key=commitment(event)
    path=META/key
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=META,delete=False) as output:
            output.write((event['model']+' '+event['phase']+' '+event['value']).encode('ascii'))
            output.flush()
            os.fchmod(output.fileno(),0o640)
            os.fsync(output.fileno())
        os.replace(output.name,path)
    qwen_live.enqueue(key)
    return key


def lookup(key):
    try:
        if not HEX.fullmatch(key):return None
        with (META/key).open('rb') as f:
            model,phase,value=f.read(96).decode('ascii').split()
        event=dict(model=model,phase=phase,value=value)
        if commitment(event)==key:return dict(event,id=key)
    except (OSError,ValueError,TypeError):
        pass
    return None
