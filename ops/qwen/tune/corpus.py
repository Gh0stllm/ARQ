"""Reviewed public QA pairs, no system messages or conversational history."""
import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOKENIZER = 'aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4'


def pairs():
    seen = set()
    for line in (HERE / 'facts.txt').read_text().splitlines():
        if line.startswith('#'):
            continue
        topic, answer, *questions = line.split('|')
        for q in questions:
            if not q or not answer or q.casefold() in seen or '<|' in q + answer:
                raise ValueError(q)
            seen.add(q.casefold())
            yield topic, q, answer


def tokenizer(path):
    from tokenizers import Tokenizer
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != TOKENIZER:
        raise ValueError('wrong tokenizer')
    return Tokenizer.from_file(str(path))


def prompt(tok, q):
    text = '<|im_start|>user\n' + q + '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
    ids = tok.encode(text, add_special_tokens=False).ids
    if len(ids) > 80 or ids[0] != 151644:
        raise ValueError(q)
    return ids
