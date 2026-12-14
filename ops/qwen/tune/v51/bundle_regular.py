"""Assemble the regular test inputs from the successful portable rehearsal."""
import io
import json
from pathlib import Path
import sys
import tarfile
from compare import HERE,suite


def pack(root,folder=HERE,checks=None):
    def rows(name):
        return [json.loads(x) for x in (root/name).read_text().splitlines()]
    events=rows('slots.jsonl')
    end=events[-1]
    meta=json.loads((root/'public.json').read_text())
    manifest=json.loads((folder/'candidate/manifest.json').read_text())
    if (end['event']!='complete' or events[-2]['roots']!=[end['root']]*4 or
        events[0]['model']!=manifest['model'] or events[0]['chain']!=meta['chain']):
        raise ValueError('incomplete portable rehearsal')
    # This anchor belongs to a disposable replay, not a mainnet prompt.
    spec=dict(chain=meta['chain'],model=manifest['model'],
              anchor=dict(height=end['height'],root=end['root'],archive=manifest['model']),
              questions=[(key,q) for key,q,_ in (suite()[:28] if checks is None else checks)])
    with tarfile.open(root/'regular.tgz','x:gz') as f:
        for src in [HERE/'committee.py',HERE/'format_wallet.py',*[HERE.parents[1]/name for name in ('layer.py','chat.py','knowledge.py')]]:
            f.add(src,'regular/'+src.name)
        data=json.dumps(spec).encode()
        info=tarfile.TarInfo('regular/spec.json')
        info.size=len(data)
        f.addfile(info,io.BytesIO(data))


if __name__=='__main__':
    pack(Path(sys.argv[1]))
