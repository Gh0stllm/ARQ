"""Validate saved answers and fail the quality check on any reviewed regression."""
from pathlib import Path
import json
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from v5.train_routes import checked,normalize
from v4.verify_quality import load,sha,tokenizer
from evaluate import tests


def main(tokenizer_path):
    if not __debug__:
        raise RuntimeError('assertions required')
    manifest=json.loads((HERE/'candidate/manifest.json').read_text())
    samples=checked()
    assert manifest['examples']==len(samples)
    assert manifest['checkpoint']==sha(HERE/'candidate/arq-gh0st-v5.safetensors')
    assert manifest['training'][-1]['sha256']==manifest['checkpoint']
    baseline=json.loads((HERE.parent/'candidate/manifest.json').read_text())['model']
    training={normalize(q) for _,q,_ in samples}
    model=manifest['model']
    tok=tokenizer(tokenizer_path)
    answers={}
    for name,file in [('check','v5/check'),('control','v5/check'),('holdout','v3/holdout'),
                      ('unseen','v4/unseen'),('probes','v3/probes'),('testset','testset'),('fresh','fresh')]:
        answers[name]=load(name,HERE,file+'.txt',tok,baseline if name=='control' else model,training)
        print(name,'keyword groups',sum(r['matches'] for r in answers[name].values()),'/',len(answers[name]))
    assert set(answers['control'])==set(answers['check'])
    assert len(answers['check'])==16
    # Regular chat uses the hosted template and a different decoding path.
    for name in ('regular','bare'):
        data=[json.loads(s) for s in (HERE/'evidence'/f'{name}.jsonl').read_text().splitlines()]
        assert len(data)==28 and len({(r['case'],r['source']) for r in data})==28
        for r in data:
            assert r['model']==model and 0<r['count']<=128
            assert r['source'] in ('testset.txt','fresh.txt','v3/holdout.txt','v5/check.txt')
            assert (r['case'],r['question']) in {(k,q) for k,q,_ in tests(r['source'])}
            assert r['question'] in r['prompt']
            assert r['prompt'].startswith('<|im_start|>user\n')==(name=='bare')
        answers[name]={r['case']:r for r in data if r['source']=='v5/check.txt'}
        assert set(answers[name])==set(answers['check'])
    review=json.loads((HERE/'review.json').read_text())
    assert set(review)=={'check','control','holdout','unseen','regular','bare'}
    for run,failures in review.items():
        assert set(failures)<=set(answers[run]) and all(failures.values())
        groups=[]
        for topic in ('w_','b_','g_'):
            suite=[k for k in answers[run] if k.startswith(topic)]
            assert suite
            groups.append((sum(k not in failures for k in suite),len(suite)))
        print(run,'reviewed wallet, bridge, general',groups)
    if any(f for run,f in review.items() if run!='control'):
        raise SystemExit('Open quality failures. Keep this candidate in staging.')


if __name__=='__main__':
    main(sys.argv[1])
