"""Grade a requested short answer. A hit does not validate any subsequent explanation."""
import json,sys
from pathlib import Path
from compare import cases

answers=dict(wallet='https://wallet.arq.fyi',gas='wGH0ST',bridge='wGH0ST',return_='ETH',
             cash='9.9',quorum='yes',overlap='4',clock='20880',fee='1',logic='no',authority='old',seed='no')
answers['return']=answers.pop('return_')
def grade(paths):
    data={}
    for path in paths:
        for line in path.read_text().splitlines():
            r=json.loads(line)
            name=r['model']
            task=r['case']
            assert r['prompt']==dict(cases)[task]
            note=bool(r.get('reference'))
            group=data.setdefault(name,{'direct':{},'with_reference':{}})['with_reference' if note else 'direct']
            assert task not in group
            text=r['answer'].strip().split('\n')[0].strip().removesuffix('.')
            if task in ['logic','quorum','seed','authority']:text=text.lower()
            group[task]=text==answers[task]
    for groups in data.values():
        assert groups['direct'].keys()==answers.keys()
        assert set(groups['with_reference'])=={'wallet','gas','bridge','return'}
    return data
if __name__=='__main__':print(json.dumps(grade(list(map(Path,sys.argv[1:]))),indent=2))
