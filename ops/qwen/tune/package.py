"""Package private staging inputs only. The upload contains disposable secret keys."""
from pathlib import Path
import io
import json
import os
import sys
import tarfile
from corpus import tokenizer, prompt
from evaluate import tests
from image import BASE, sha
import numpy as np

HERE = Path(__file__).resolve().parent
CONSENSUS = HERE.parent / 'consensus'
SAFETY = HERE.parent / 'safety'
CASES = ['mode', 'privacy', 'security', 'deposit', 'return']


def add(tar, name, data):
    item = tarfile.TarInfo(name)
    item.size = len(data)
    item.mode = 0o600
    tar.addfile(item, io.BytesIO(data))


def package(work, base, candidate, record, tokpath, *, questions=None, cases=CASES):
    os.umask(0o077)
    spec = json.loads(record.read_text())
    target = spec['model']
    if sha(base) != BASE or sha(candidate) != target or target == BASE:
        raise ValueError('bad image')
    original, tuned = [np.memmap(p, mode='r', dtype='uint8') for p in (base, candidate)]
    with (work/'delta').open('xb') as f:
        for start, length in sorted(spec['changed']):
            end = start + length
            f.write((tuned[start:end] ^ original[start:end]).tobytes())
    manifest = (CONSENSUS/'manifest.py').read_text().replace(BASE, target).encode()
    trial = (CONSENSUS/'trial.py').read_text().replace("base=Path('/opt/arq-qwen')","base=Path.cwd()")
    trial = trial.replace('def upload():', """def upload():
    from restore_trial import restore
    restore(Path('/opt/arq-qwen/model.gguf'))""")
    with tarfile.open(work/'upload.tgz','x:gz',compresslevel=2) as bundle:
        with tarfile.open(work/'trial.tgz') as src:
            for member in src:
                if member.name not in ('trial.py','manifest.py'):
                    bundle.addfile(member, src.extractfile(member) if member.isfile() else None)
        add(bundle, 'trial.py', trial.encode())
        add(bundle, 'manifest.py', manifest)
        bundle.add(HERE/'restore_trial.py','restore_trial.py')
        bundle.add(work/'delta','delta')
        bundle.add(record,'delta.json')
    tok = tokenizer(tokpath)
    if questions is None:
        questions = {key:q for key,q,_ in tests()}
    lines = ['120 '+' '.join(map(str,prompt(tok, questions[key]))) for key in cases]
    with tarfile.open(work/'check.tgz','x:gz') as bundle:
        bundle.add(CONSENSUS/'workers.py','workers.py')
        for name in ('gate.py','portable.py','faults.py'):
            bundle.add(SAFETY/name, name)
        bundle.add(work/'kernel','kernel')
        add(bundle, 'inputs.txt', ('\n'.join(lines)+'\n').encode())


if __name__ == '__main__':
    package(*map(Path,sys.argv[1:]))
