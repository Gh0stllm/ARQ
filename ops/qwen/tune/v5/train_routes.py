"""Reduce direction confusion by teaching both actions together. Local LoRA only."""
import argparse
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from v4.train_refined import rows, normalize

ROUTE = ("Deposit: lock GH0ST on Robinhood Chain to receive wGH0ST on ARQ. "
         "Return: burn wGH0ST on ARQ to release GH0ST on Robinhood Chain. "
         "Verify the full receiving address.")
GAS = ("Robinhood Chain gas uses ETH. ARQ EVM gas uses wGH0ST. Native ARQ transfers use ARQ. "
       "Check the fee quote before signing.")
OWNER = ("A watch alias is read-only. Verify the exact receiving smart wallet address. "
         "Its owner address can differ. Never substitute one for the other.")


def examples():
    # A single directional label was unreliable even on relatively short questions.
    for topic, question, answer in rows():
        if topic in {'deposit','bridge','return','withdraw'}:
            answer=ROUTE
        elif topic=='gas':
            answer=GAS
        elif topic=='alias':
            answer=OWNER
        yield topic,question,answer
    for network in ('Robinhood Chain','ARQ EVM','RH','the EVM side of ARQ'):
        for question in ('Which asset covers fees on {}?', 'What do I reserve for gas on {}?',
                         'I have a payment on {}. Which coin pays transaction costs?',
                         'Which tokens pay the network fee for a bridge transaction on {}?'):
            yield 'gas',question.format(network),GAS
    for source,destination,token in [('Robinhood','ARQ','GH0ST'),('ARQ','Robinhood','wGH0ST')]:
        for question in ('How does {token} get from {source} to {destination}?',
                         'If I start on {source}, what happens to {token} before I get paid on {destination}?',
                         'Moving my assets into {destination} from {source}. What gets locked or burned?',
                         'Which side handles the original coin when bridging from {source}?',
                         'Is {token} destroyed when I cross from {source}?',
                         'What arrives in my account on {destination} if I send {token} via the bridge?'):
            yield 'bridge',question.format(source=source,destination=destination,token=token),ROUTE
    for n in (3,4,5,6,8,10,12,24):
        yield 'time',f'Convert {n} hours to minutes.',f'{n} hours × 60 minutes per hour = {n*60} minutes.'


def checked():
    tests=['testset.txt','fresh.txt','v3/holdout.txt','v3/probes.txt','v4/unseen.txt','v5/check.txt']
    reserved={normalize(row.split('|')[1]) for file in tests
              for row in (HERE.parent/file).read_text().splitlines() if row and not row.startswith('#')}
    samples=list(examples())
    seen=set()
    for _,q,_ in samples:
        if normalize(q) in reserved or q.casefold() in seen:
            raise ValueError(q)
        seen.add(q.casefold())
    return samples


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for arg in ('base','lib','tokenizer','output'):
        parser.add_argument(arg,type=Path)
    parser.add_argument('--epochs',type=int,default=4)
    samples=checked()
    print('samples',len(samples),flush=True)
    import train
    train.train(parser.parse_args(),samples=samples,rate=0.00025)
