"""Correction pass for fee asset confusion. Never train on the evaluation questions."""
from pathlib import Path
import sys
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent/'v51'),str(HERE.parent)]
from data import FACTS,rows,normalize,chat,prompt
from compare import suite
from final_check import questions


def extra():
    for place in ('Robinhood Chain','RH','ARQ EVM','native ARQ'):
        for currency in ('ETH','wGH0ST','GH0ST','ARQ'):
            yield f'Are fees on {place} charged in {currency}?'
            yield f'Can I pay network charges with {currency} when using {place}?'
            yield f'Is {currency} the token I need for gas on {place}?'
        for act in ('transfer','swap','payment','bridge operation'):
            yield f'Which asset does {place} charge for a {act}?'
    for thing in ('the transaction fee','the cost of gas','the execution charge'):
        yield f'Do I pay {thing} in ether on RH or on ARQ EVM?'
        yield f'Which network takes wGH0ST for {thing}, Robinhood or ARQ EVM?'


def correction():
    reserved={normalize(q) for _,q,_ in suite()+list(questions())+list(rows())}
    for q in extra():
        if normalize(q) in reserved:
            raise ValueError(q)
        reserved.add(normalize(q))
        yield q,FACTS['gas']
    # Include previous examples to limit drift on the other topics.
    counts={}
    for topic,q,a in rows():
        counts[topic]=counts.get(topic,0)+1
        if counts[topic]<=10 or topic=='gas':
            yield q,a


def dataset(tok):
    for q,a in correction():
        ids=tok.encode(a,add_special_tokens=False).ids+[151645]
        yield prompt(tok,q),ids
        yield tok.encode(chat.format_chat([q]),add_special_tokens=False).ids,ids
