"""Explicit public submissions only. Regular chat history is never an input."""
import json,re,socket
import layer

CONSENT='publish-this-prompt-and-output-v1'
def exchange(req):
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
        client.settimeout(5)
        client.connect('/run/arq-q20-sign/public.sock')
        client.sendall(layer.canonical(req))
        client.shutdown(socket.SHUT_WR)
        with client.makefile('rb') as r:return json.loads(r.read(16384))

def handle(path,body):
    key=body.get('id')
    if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{64}',key):return 400,{}
    try:
        if path=='/api/public':
            if set(body)!={'id','consent','prompt'} or body['consent']!=CONSENT:return 403,{}
            text=body['prompt']
            if not isinstance(text,str) or not text.strip() or len(text.encode())>512 or '<|' in text:
                return 400,{}
            prompt='<|im_start|>user\n'+text+'<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
            tokens=layer.post(0,'/tokenize',dict(content=prompt,add_special=False,parse_special=True))['tokens']
            if not 1<=len(tokens)<=80:return 422,dict(state='length')
            req=dict(id=key,consent=CONSENT,tokens=tokens)
        else:
            if path!='/api/public-status' or set(body)!={'id'}:return 400,{}
            req=dict(id=key)
        code,res=exchange(req)
        if res.get('tokens'):
            ids=res.pop('tokens')
            end=next((i for i,t in enumerate(ids) if t in (151643,151644,151645)),len(ids))
            res['text']=layer.post(0,'/detokenize',dict(tokens=ids[:end]))['content'] if end else ''
        return code,res
    except (OSError,KeyError,ValueError,RuntimeError,TypeError):
        return 503,dict(state='paused')
