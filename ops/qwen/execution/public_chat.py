"""Explicit public submissions only. Regular chat history is never an input."""
import json,re,socket
import layer
import knowledge

CONSENT='publish-this-prompt-and-output-v1'
def exchange(req):
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
        client.settimeout(5)
        client.connect('/run/arq-q20-sign/public.sock')
        client.sendall(layer.canonical(req))
        client.shutdown(socket.SHUT_WR)
        with client.makefile('rb') as r:return json.loads(r.read(16384))

def public_tokens(text, block=None):
    user = '<|im_start|>user\n'+text+'<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
    for context in knowledge.public_contexts(text, block):
        system = '<|im_start|>system\n'+context+'<|im_end|>\n' if context else ''
        ids = layer.post(0, '/tokenize', dict(content=system+user, add_special=False, parse_special=True))['tokens']
        if 1 <= len(ids) <= 80:
            return ids
    return None


def handle(path,body,block=None):
    key=body.get('id')
    if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{64}',key):return 400,{}
    try:
        if path=='/api/public':
            if set(body)!={'id','consent','prompt'} or body['consent']!=CONSENT:return 403,{}
            text=body['prompt']
            if not isinstance(text,str) or not text.strip() or len(text.encode())>512 or any(x in text for x in ('<|','<think>','</think>','\x00')):
                return 400,{}
            tokens=public_tokens(text,block)
            if tokens is None:return 422,dict(state='length')
            req=dict(id=key,consent=CONSENT,tokens=tokens)
        else:
            if path!='/api/public-status' or set(body)!={'id'}:return 400,{}
            req=dict(id=key)
        code,res=exchange(req)
        if path == '/api/public' and code == 202:
            # Present the reviewed note separately. The sponsor and decoder never see this UI field.
            topics = knowledge.topics_for([text])
            if topics and topics[0] != 'unknown':
                source, note = knowledge.PROJECT[topics[0]]
                res['reference'] = dict(url=source[1], note=note)
        if res.get('tokens'):
            ids=res.pop('tokens')
            end=next((i for i,t in enumerate(ids) if t in (151643,151644,151645)),len(ids))
            res['text']=layer.post(0,'/detokenize',dict(tokens=ids[:end]))['content'] if end else ''
        return code,res
    except (OSError,KeyError,ValueError,RuntimeError,TypeError):
        return 503,dict(state='paused')
