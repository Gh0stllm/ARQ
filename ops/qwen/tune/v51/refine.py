"""Resume the v5 adapter on the pinned original weights. Only assistant tokens contribute."""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import random
import time
from data import HERE,dataset
from corpus import tokenizer
from train import FIRST,SEED,SCALE,model_from,sha,mx,nn,optim,tree_flatten

PARENT='1c36b366cf12f6becbbbee4ca70526f619ae8264fb2559a188ea6642dbbfdee6'
RATE=0.00011


def prepare(model,examples):
    groups=defaultdict(list)
    for p,y in examples:
        width=32*math.ceil((len(p)+len(y)-1)/32)
        groups[width].append((p,y))
    for width,rows in sorted(groups.items()):
        if width>384:
            raise ValueError('check chat template')
        n=max(len(y) for p,y in rows)
        x=mx.array([(p+y)[:-1]+[0]*(width-len(p)-len(y)+1) for p,y in rows])
        offsets=mx.array([[len(p)-1+i if i<len(y) else 0 for i in range(n)] for p,y in rows])
        labels=mx.array([y+[-1]*(n-len(y)) for p,y in rows])
        features=[]
        for i in range(0,len(rows),8):
            h=model.embed_tokens(x[i:i+8])
            for layer in model.layers[:FIRST]:
                h=layer(h,mask='causal')
            mx.eval(h)
            features.append(h)
        group=mx.concatenate(features),offsets,labels
        mx.eval(group)
        yield group


def loss(model,h,positions,labels):
    for layer in model.layers[FIRST:]:
        h=layer(h,mask='causal')
    selected=h[mx.arange(h.shape[0])[:,None],positions]
    logits=model.embed_tokens.as_linear(model.norm(selected))
    valid=labels>=0
    ce=nn.losses.cross_entropy(logits.astype(mx.float32),mx.maximum(labels,0))
    return (ce*valid).sum()/valid.sum()


def run(args, *, source=None, digest=PARENT, examples=dataset, rate=RATE, epochs=3):
    started=time.monotonic()
    parent=source or HERE.parent/'v5/candidate/arq-gh0st-v5.safetensors'
    if sha(parent)!=digest:
        raise ValueError('wrong starting adapter')
    args.output.mkdir(exist_ok=False,parents=True)
    rng=random.Random(SEED)
    mx.random.seed(SEED)
    model=model_from(args.base,args.lib)
    params=mx.load(str(parent))
    shapes=lambda weights:{k:v.shape for k,v in weights.items()}
    if shapes(params)!=shapes(dict(tree_flatten(model.trainable_parameters()))):
        raise ValueError('adapter mismatch')
    model.load_weights(list(params.items()),strict=False)
    groups=list(prepare(model,examples(tokenizer(args.tokenizer))))
    print('prepared',sum(len(g[0]) for g in groups),'examples',flush=True)
    grad=nn.value_and_grad(model,loss)
    opt=optim.AdamW(learning_rate=rate,weight_decay=.01)
    step=0
    for epoch in range(1,epochs+1):
        batches=[]
        for group in groups:
            indexes=list(range(len(group[0])))
            rng.shuffle(indexes)
            batches.extend((group,indexes[i:i+8]) for i in range(0,len(indexes),8))
        rng.shuffle(batches)
        total=tokens=0
        for group,indexes in batches:
            step+=1
            batch=mx.array(indexes)
            h,pos,y=(array[batch] for array in group)
            opt.learning_rate=rate*min(1.,step/8)*(1 if epoch<3 else .55)
            value,grads=grad(model,h,pos,y)
            grads,norm=optim.clip_grad_norm(grads,1.)
            opt.update(model,grads)
            count=(y>=0).sum()
            mx.eval(value,model.trainable_parameters(),opt.state,norm,count)
            if not math.isfinite(value.item()+norm.item()):
                raise ValueError('divergence')
            tokens+=count.item()
            total+=value.item()*count.item()
            if step==1 or not step%20:
                print('step',step,'loss',round(value.item(),4),'seconds',round(time.monotonic()-started,2),flush=True)
        out=args.output/f'epoch-{epoch}.safetensors'
        mx.save_safetensors(str(out),dict(tree_flatten(model.trainable_parameters())),metadata={'scale':str(SCALE)})
        print(json.dumps(dict(epoch=epoch,steps=step,train_loss=total/tokens,sha256=sha(out),
                              seconds=time.monotonic()-started,peak_bytes=mx.get_peak_memory())),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ('base','lib','tokenizer','output'):
        parser.add_argument(key,type=Path)
    run(parser.parse_args())
