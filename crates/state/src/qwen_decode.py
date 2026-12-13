"""Local CPU kernel for the isolated four-seat execution trial. No remote backend."""
import http.client
import json
import sys

def decode(seat, prefix, count):
    if seat not in range(4) or not 1 <= len(prefix) <= 319 or not 1 <= count <= 64:
        raise ValueError('invalid execution bounds')
    request=dict(prompt=prefix, n_predict=count, temperature=0, top_k=1,
                 repeat_penalty=1, seed=42, cache_prompt=True, stream=False,
                 return_tokens=True, ignore_eos=True, id_slot=0)
    c=http.client.HTTPConnection('127.0.0.1',17400+seat,timeout=18)
    try:
        c.request('POST','/completion',json.dumps(request),{'Content-Type':'application/json'})
        response=c.getresponse()
        if response.status!=200:
            raise ValueError('kernel unavailable')
        result=json.loads(response.read(65536))
    finally:
        c.close()
    ids=result['tokens']
    if (result['truncated'] or result['stop_type']!='limit' or len(ids)!=count
            or result['tokens_predicted']!=count
            or any(type(n) is not int or n<0 or n>=151936 for n in ids)):
        raise ValueError('invalid token slice')
    return ids

if __name__=='__main__':
    seat,count,*prefix=map(int,sys.argv[1:])
    for token in decode(seat,prefix,count):
        sys.stdout.buffer.write(token.to_bytes(4,'little'))
