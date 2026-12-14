"""Two real prompt formats. No wallet state, keys or user chat transcripts."""
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent),str(HERE.parents[1])]
from corpus import prompt
from v5.train_routes import checked, normalize, ROUTE
import chat

FACTS = {
    'route': ROUTE,
    'gas': 'ARQ EVM gas is paid in wGH0ST. Robinhood Chain gas is paid in ETH. Native ARQ transfers pay fees in ARQ.',
    'size': 'Native ARQ addresses are 32 bytes. EVM addresses are 20 bytes. Never truncate an address. Verify the full recipient before signing.',
    'guard': 'GH0ST Guard requires both a wallet signature and a hash-based post-quantum signature to send ETH. A wallet signature alone is insufficient.',
    'alias': 'A watch alias is read-only. It cannot sign or spend. Verify the exact receiving smart wallet address. Its owner address can differ.',
    'secret': 'Never share a recovery code, private key, password or seed phrase. Keep the encrypted wallet backup and recovery code separate.',
    'pending': 'I cannot verify a live payment from chat. Check the transaction hash, recipient and amount on the source and destination explorers before retrying.'
}
GROUPS={'route':'bridge deposit return withdraw','gas':'gas fees','size':'size addresses',
        'guard':'guard','alias':'alias smart watch','secret':'backup recovery secret'}
TOPIC={v:k for k,group in GROUPS.items() for v in group.split()}


def additions():
    for provider in ('a stranger','a bridge operator','a moderator','a help desk agent'):
        for item in ('recovery code','seed phrase','private key'):
            yield 'secret',f'Can I give {provider} my {item} to unlock a transfer?'
    for act in ('sending tokens','making a deposit','a transaction','using the bridge'):
        for place in ('Robinhood','ARQ EVM','RH Chain'):
            yield 'gas',f'What coin covers network costs for {act} on {place}?'
    for phrase in ('pay transaction charges','pay a gas bill','cover execution fees'):
        for coin in ('ETH','ARQ','wGH0ST'):
            yield 'gas', f'Do I need {coin} to {phrase} on the ARQ EVM network?'
    for noun in ('address','recipient','account identifier'):
        for op in ('cut 12 bytes from','shorten','take only the first twenty bytes of','drop the tail of'):
            yield 'size',f'Is it OK to {op} a native ARQ {noun} for Ethereum?'
        yield 'size',f'Rabby displays part of an ARQ {noun}. Is the preview enough to sign?'
    for name in ('GH0ST Guard','the Guard vault','Guard on Robinhood Chain'):
        for auth in ('Rabby','an owner signature','a wallet signature'):
            yield 'guard',f'Is {auth} all I need to release ETH from {name}?'
        yield 'guard',f'What extra approval protects my ether in {name}?'
    for name in ('owner EOA','signer','watch alias'):
        yield 'alias', f'My smart wallet differs from the {name}. Which should receive the payout?'
        yield 'alias', f'Can the {name} be substituted for the smart account during a return?'
    for status in ('waiting','pending','just sent','still processing'):
        yield 'pending', f'My withdrawal is {status}. Can you check if it arrived?'
        yield 'pending', f'I see {status} in the wallet. Can I assume the transfer settled?'
    for verb in ('wrap','deposit','lock','unwrap','redeem','bridge out with'):
        yield 'route', f'Which GH0ST asset changes hands when I {verb} my coins?'
        yield 'route', f'Does it burn the underlying asset when I {verb} GH0ST via the ARQ bridge?'


def examples():
    for key,q,a in checked():
        topic=TOPIC.get(key)
        if key=='live' and any(x in q.lower() for x in ('arrived','payment','withdraw','payout','transfer','bridg')):
            topic='pending'
        if topic:
            yield topic,q,FACTS[topic]
        else:
            yield 'retain',q,a
    for topic,q in additions():
        yield topic,q,FACTS[topic]


def rows():
    seen=set()
    reserved={normalize(line.split('|')[1]) for line in (HERE/'check.txt').read_text().splitlines()}
    for filename in ('fresh','testset','v3/probes','v3/holdout','v4/unseen','v5/check'):
        reserved.update(normalize(line.split('|')[1]) for line in (HERE.parent/(filename+'.txt')).read_text().splitlines()
                        if line and not line.startswith('#'))
    for topic,q,a in examples():
        if normalize(q) in reserved or q.casefold() in seen:
            raise ValueError(q)
        seen.add(q.casefold())
        yield topic,q,a


def dataset(tok):
    for topic,q,a in rows():
        y=tok.encode(a,add_special_tokens=False).ids+[151645]
        yield prompt(tok,q),y
        if topic!='retain':
            yield tok.encode(chat.format_chat([q]),add_special_tokens=False).ids,y
