"""One low-rate update on paired fee and route questions using the same assets."""
import sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'v55'))
from heldout_check import heldout,prompts,balanced,rows,correction,normalize
from fees import FACTS,chat,prompt

PARENT='e87250552eed995b2dc9e34070a6a6b91f3ac753cd2c6a38ce986752be26b573'
RATE=.000004


def pairs():
    for location in ('Robinhood Chain','RH','Robinhood'):
        for action in ('deposit GH0ST','lock GH0ST in escrow','bridge GH0ST to ARQ','wrap my tokens'):
            context=f'I want to {action} from {location}. '
            yield context+'Is the network fee taken in GH0ST or ether?',FACTS['gas']
            yield context+'Does it take ETH to cover the fee?',FACTS['gas']
            yield context+'Do I pay transaction fees in the same asset I deposit?',FACTS['gas']
            yield context+'What happens to my original tokens?',FACTS['route']
            yield context+'Which token is delivered on the other side?',FACTS['route']


def mix():
    reserve={normalize(q) for _,q,_ in prompts()+list(heldout())+list(rows())}
    reserve.update(normalize(q) for q,_ in list(balanced())+list(correction()))
    for q,a in pairs():
        if normalize(q) in reserve:
            raise ValueError(q)
        reserve.add(normalize(q))
        yield q,a
    for i,(q,a) in enumerate(balanced()):
        if i%3==0:
            yield q,a


def dataset(tok):
    for q,a in mix():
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
