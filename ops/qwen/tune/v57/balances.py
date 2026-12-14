"""Repeat the controlled update from v5.5 with explicit balance visibility examples."""
from pathlib import Path
import sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'v56'))
from mixed import FACTS,chat,prompt,mix,normalize,heldout,prompts,rows,correction,balanced,PARENT,RATE

BALANCE="I can't see your wallet balance. Check the correct network and address in your wallet or explorer. Never share private keys."


def samples():
    previous=list(mix())
    reserved={normalize(q) for _,q,_ in prompts()+list(heldout())+list(rows())}
    reserved.update(normalize(q) for q,_ in previous+list(correction())+list(balanced()))
    yield from previous
    for noun in ('wallet','ARQ account','GH0ST Wallet','Rabby wallet'):
        for phrase in ('Can you read the current balance of my','Show me the token balance in my','Can you check my available balance in my'):
            q=f'{phrase} {noun}?'
            if normalize(q) in reserved:
                raise ValueError(q)
            reserved.add(normalize(q))
            yield q,BALANCE
        q=f'In my {noun}, what balance is used for ARQ EVM execution fees?'
        if normalize(q) in reserved:
            raise ValueError(q)
        reserved.add(normalize(q))
        yield q,FACTS['gas']


def dataset(tok):
    for q,a in samples():
        y=tok.encode(a,add_special_tokens=False).ids+[151645]
        yield prompt(tok,q),y
        yield tok.encode(chat.format_chat([q]),add_special_tokens=False).ids,y


if __name__=='__main__':
    import argparse
    from refine import run
    p=argparse.ArgumentParser()
    for key in ('base','lib','tokenizer','output'):
        p.add_argument(key,type=Path)
    run(p.parse_args(),source=HERE.parent/'v55/candidate/arq-gh0st-v55.safetensors',
        digest=PARENT,examples=dataset,rate=RATE,epochs=1)
