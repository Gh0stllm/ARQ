"""Project the portable, signed Qwen step separately from the receipt commitment."""
import hashlib,struct

TAG=b'ARQ_QWEN_STEP_2'
MODEL='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
TUNED='b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'
SIZE=1107409472
WIDTH=2**25

def split(raw,chain,h,receipt):
    if (not raw.startswith(TAG+bytes.fromhex(chain)+struct.pack('<Q',h))
        or h<62060 or len(raw)<93):
        raise ValueError('invalid execution header')
    info=dict(model=MODEL,parent=raw[55:87].hex())
    op=raw[87]
    pos=88
    if op==6:
        from model_archive import decode
        if receipt.get('output',''):
            raise ValueError('archive must have no output')
        return decode(raw,h)
    if op==2:
        part=raw[pos]
        if part>=45:raise ValueError('bad model part')
        if part>=34:
            if h<63044:raise ValueError('early upgrade')
            part=22+(part-34)
            info.update(model=TUNED,revision=2)
        pos+=1
        length=min(SIZE-part*WIDTH,WIDTH)
        info.update(kind='archive',part=part,parts=34,size=length,
                    sha3=hashlib.sha3_256(memoryview(raw)[pos:pos+length]).hexdigest())
        pos+=length
    else:
        if op==0:
            length=struct.unpack_from('<I',raw,pos)[0]
            pos+=4
            req=raw[pos:pos+length]
            pos+=length
            if req[115:147].hex()==TUNED and h>=63044:
                info.update(model=TUNED)
            if (len(req)<188 or req[114]!=3 or req[2:34].hex()!=chain or req[115:147].hex()!=info['model']
                or req[167:182]!=b'ARQ_QWEN_OPEN_1' or not 1<=req[183]<=80):
                raise ValueError('bad prompt call')
            prompt=list(struct.unpack_from('<%dI'%req[183],req,184))
            info.update(kind='open',request=hashlib.sha3_256(req).hexdigest(),cursor=0,
                        sponsor=req[34:66].hex(),limit=req[182],prompt=prompt)
        elif op in (1,5):
            if op==5:
                if h<63044:raise ValueError('early upgrade')
                info.update(model=TUNED)
            info.update(kind='continue',request=raw[pos:pos+32].hex(),cursor=raw[pos+32])
            pos+=33
        else:raise ValueError('bad operation')
        count=raw[pos]
        pos+=1
        if not 1<=count<=20:raise ValueError('bad count')
        result=bytes.fromhex(receipt['output'])
        info.update(count=count,tokens=list(struct.unpack('<%dI'%count,result)))
    n=struct.unpack_from('<I',raw,pos)[0]
    batch=raw[pos+4:]
    if n!=len(batch) or not batch.startswith(b'ARQ_TRANSFER_BATCH_V1'):
        raise ValueError('bad payment framing')
    return batch,info
