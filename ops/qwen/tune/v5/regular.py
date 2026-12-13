"""Use the same regular-chat conditions as the fourth model with a new image pin."""
from pathlib import Path
import sys
import json
import argparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from v4.regular import server, chat, layer, sha, tests


def run(binary, model, user_only=False):
    digest=sha(model)
    expected=json.loads((HERE/'candidate/manifest.json').read_text())['model']
    if digest!=expected:
        raise ValueError('unexpected model')
    with server(binary,model) as post:
        for src in ('testset.txt','fresh.txt','v3/holdout.txt','v5/check.txt'):
            for name,question,_ in tests(src):
                if src!='v5/check.txt' and name not in (
                    'mode','guard','reverse','random_fact','random_math','w_guard_single',
                    'w_owner','w_length','b_in','b_exit','b_both','b_reversal'):
                    continue
                prompt=chat.format_chat([question])
                if user_only:
                    prompt=prompt[prompt.index('<|im_start|>user\n'):]
                result=post(dict(layer.PARAMS,prompt=prompt))
                print(json.dumps(dict(case=name,model=digest,source=src,question=question,
                    text=result['content'],prompt=prompt,count=result['tokens_predicted'])),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('binary',type=Path)
    parser.add_argument('model',type=Path)
    parser.add_argument('--user-only',action='store_true')
    run(**vars(parser.parse_args()))
