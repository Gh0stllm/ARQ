"""Check prompts and decoding with no model or network access."""
import hashlib
import json
import sys
from pathlib import Path
from corpus import HERE, tokenizer, prompt, pairs
from evaluate import tests, score
from image import sha

END = (151643, 151644, 151645)
manifest = json.loads((HERE/'candidate/manifest.json').read_text())


def check(tok, name, digest, questions):
    rows = list(map(json.loads, (HERE/'evidence'/(name+'.jsonl')).read_text().splitlines()))
    for (key, q, groups), row in zip(tests(questions), rows, strict=True):
        assert (row['model'], row['case'], row['question']) == (digest, key, q)
        assert row['input'] == prompt(tok, q)
        output = row['output']
        assert 0 < len(output) <= 120
        assert len(output) == 120 or output[-1] in END
        if output[-1] in END:
            output = output[:-1]
        assert all(0 <= t < 151936 and t not in END for t in output)
        assert tok.decode(output, skip_special_tokens=False) == row['text']
        assert score(row['text'], groups) == row['matches']
    print(name, sum(r['matches'] for r in rows), '/', len(rows))
    return rows


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('enable assertions')
    tok = tokenizer(sys.argv[1])
    assert sha(HERE/'candidate/arq-gh0st-v2.safetensors') == manifest['checkpoint']
    assert sha(HERE/'facts.txt') == manifest['facts_sha256']
    assert len(list(pairs())) == manifest['examples']
    assert not ({q.casefold() for _, q, _ in tests()} & {q.casefold() for _, q, _ in tests('fresh.txt')})
    for name, digest, questions in [
        ('baseline', manifest['base'], 'testset.txt'),
        ('candidate', 'cbc4ab956345b3f7ad720a05dfba3862b849474da5165766ee87e0cdec333d27', 'testset.txt'),
        ('second', manifest['model'], 'testset.txt'),
        ('origfresh', manifest['base'], 'fresh.txt'),
        ('fresh', manifest['model'], 'fresh.txt'),
    ]:
        check(tok, name, digest, questions)
