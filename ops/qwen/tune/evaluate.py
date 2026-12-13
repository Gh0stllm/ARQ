"""Evaluate greedy portable decoding. Preserve raw answers for manual review."""
import json
import subprocess
import sys
from pathlib import Path
from corpus import HERE, pairs, prompt, tokenizer
from image import sha


def tests(filename='testset.txt'):
    trained = {q.casefold() for _,q,_ in pairs()}
    seen = set()
    for line in (HERE/filename).read_text().splitlines():
        if line.startswith('#'):
            continue
        name, q, *groups = line.split('|')
        if q.casefold() in trained or name in seen or not groups:
            raise ValueError(name)
        seen.add(name)
        yield name, q, groups


def score(text, groups):
    t = text.casefold().replace(',', '').replace('‑','-')
    return all(any(v in t for v in g.split('/')) for g in groups)


def run(tok, exe, path, filename='testset.txt'):
    digest = sha(path)
    with subprocess.Popen([exe, path, '1'], text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        for name, q, groups in tests(filename):
            ids = prompt(tok, q)
            print(120, *ids, file=p.stdin, flush=True)
            tokens = json.loads(p.stdout.readline())['tokens']
            stop = next((i for i,t in enumerate(tokens) if t in (151643,151644,151645)),len(tokens))
            answer = tok.decode(tokens[:stop], skip_special_tokens=False)
            print(json.dumps(dict(model=digest, case=name, question=q, input=ids, text=answer,
                                  output=tokens[:stop+1], matches=score(answer, groups))),flush=True)
        p.stdin.close()
        if p.wait():
            raise RuntimeError('kernel failed')


if __name__ == '__main__':
    run(tokenizer(sys.argv[1]), *sys.argv[2:])
