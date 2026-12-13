"""Recheck the three portable decoders' saved inputs, token outputs, overlap and review counts."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from corpus import tokenizer, prompt
from evaluate import tests, score
from check_answers import END
from v4.train_refined import rows, normalize
from v3.train_balanced import checked
from image import sha


def load(name, folder, source, tok, model, training):
    records = [json.loads(line) for line in (folder/'evidence'/f'{name}.jsonl').read_text().splitlines()]
    check_cases = list(tests(source))
    assert records and len(records)==len(check_cases)
    for row, (case,q,terms) in zip(records,check_cases,strict=True):
        assert row['model']==model and row['case']==case and row['question']==q
        assert normalize(q) not in training and row['input']==prompt(tok,q)
        ids = row['output']
        assert 0 < len(ids) <= 120 and (len(ids)==120 or ids[-1] in END)
        visible = ids[:-1] if ids[-1] in END else ids
        assert all(type(x) is int and 0<=x<151936 and x not in END for x in visible)
        assert tok.decode(visible,skip_special_tokens=False)==row['text']
        assert row['matches']==score(row['text'],terms)
    return {r['case']:r for r in records}


def main(path):
    if not __debug__:
        raise RuntimeError('assertions required')
    tok=tokenizer(path)
    v3,v4=ROOT/'v3',ROOT/'v4'
    baseline=json.loads((ROOT/'candidate/manifest.json').read_text())['model']
    found={}
    for version,folder,examples in [(3,v3,checked()),(4,v4,rows())]:
        m=json.loads((folder/'candidate/manifest.json').read_text())
        assert m['examples']==len(examples)
        assert sha(folder/'candidate'/f'arq-gh0st-v{version}.safetensors')==m['checkpoint']
        training={normalize(q) for _,q,_ in examples}
        for name,source in [('probes','v3/probes.txt'),('holdout','v3/holdout.txt'),('testset','testset.txt'),('fresh','fresh.txt')]:
            found[f'v{version}/{name}']=load(name, folder, source, tok, m['model'], training)
        if version==4:
            found['v4/unseen']=load('unseen',v4,'v4/unseen.txt',tok,m['model'],training)
    for name,folder,save,source in [('probes',v3,'model2','v3/probes.txt'),('holdout',v3,'served','v3/holdout.txt'),('unseen',v4,'baseline','v4/unseen.txt')]:
        found['v2/'+name]=load(save,folder,source,tok,baseline,set())
    for name,answers in sorted(found.items()):
        print(name,'keyword groups',sum(x['matches'] for x in answers.values()),'/',len(answers))

    review=json.loads((v4/'review.json').read_text())
    assert set(review)=={'v2/holdout','v3/holdout','v4/holdout','v2/unseen','v4/unseen'}
    for run, failures in review.items():
        answers=found[run]
        assert set(failures)<=set(answers) and all(failures.values())
        counts=[]
        for prefix in ('w_', 'b_', 'g_'):
            keys=[k for k in answers if k.startswith(prefix)]
            assert len(keys)==(8 if prefix=='g_' else 4)*(2 if run.endswith('/holdout') else 1)
            counts.append((sum(k not in failures for k in keys),len(keys)))
        print(run,'reviewed wallet, bridge, general',counts)
    if review['v4/holdout'] or review['v4/unseen']:
        print('Quality review has open failures. Keep this checkpoint in staging.')


if __name__=='__main__':
    main(sys.argv[1])
