"""Balance smart account ownership examples against gas and route examples."""
import sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'v52'))
from fees import FACTS,correction,normalize,chat,prompt,rows
from evaluate_fees import cases


def additional():
    for where in ('on Robinhood','on RH','after a bridge withdrawal','for the return transfer'):
        for role in ('signer','owner EOA','owner address','watch-only address'):
            yield 'alias', f'The {role} differs from my smart account. Which address is the recipient {where}?'
            yield 'alias', f'Do I use the contract wallet or the {role} {where}?'
        for noun in ('smart wallet','contract account','smart account'):
            yield 'alias', f'Can the address of a {noun} differ from the owner {where}?'
            yield 'alias', f'Is a separate EOA a safe substitute for the receiving {noun} {where}?'
    for place in ('Robinhood','ARQ','RH Chain'):
        yield 'alias', f'Can my watch entry authorize a payout on {place}?'
        yield 'pending', f'Can you prove that my transfer has already arrived on {place}?'
        yield 'route', f'Describe what the bridge locks and burns for transfers to and from {place}.'


def balanced():
    reserved={normalize(q) for _,q,_ in cases()+list(rows())}
    fees=list(correction())
    reserved.update(normalize(q) for q,_ in fees)
    for topic,q in additional():
        if normalize(q) in reserved:
            raise ValueError(q)
        reserved.add(normalize(q))
        yield q,FACTS[topic]
    # Replay older examples, undersampling the last correction's dominant topic.
    for i,(q,a) in enumerate(fees):
        if a!=FACTS['gas'] or i%3==0:
            yield q,a


def dataset(tok):
    for q,a in balanced():
        y=tok.encode(a,add_special_tokens=False).ids+[151645]
        yield prompt(tok,q),y
        yield tok.encode(chat.format_chat([q]),add_special_tokens=False).ids,y


PARENT='44621cd0cbcd452ae49f2a8848b9e2f654e65f1909cb305d5ab969ad26bbfffb'
RATE=0.000024

if __name__=='__main__':
    import argparse
    from refine import run
    p=argparse.ArgumentParser()
    for name in ('base','lib','tokenizer','output'):
        p.add_argument(name,type=Path)
    run(p.parse_args(),source=HERE.parent/'v52/candidate/arq-gh0st-v52.safetensors',
        digest=PARENT,examples=dataset,rate=RATE,epochs=1)
