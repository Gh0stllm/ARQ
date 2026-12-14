"""Compare the regular formatter change, with a full rerun of the suite."""
from pathlib import Path
import argparse,json
from compare import HERE,layer,suite,server,sha
from format_wallet import format_regular,recipient_question


def run(binary,model):
    digest=sha(model)
    if digest!=json.loads((HERE/'candidate/manifest.json').read_text())['model']:
        raise ValueError('wrong model')
    with server(binary,model) as post:
        for key,q,topic in suite():
            formatted=format_regular([q])
            result=post(dict(layer.PARAMS,prompt=formatted))
            print(json.dumps(dict(case=key,question=q,topic=topic,model=digest,mode='routed',
                                  compact=recipient_question([q]),prompt=formatted,
                                  text=result['content'],count=result['tokens_predicted'])),flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('binary',type=Path)
    p.add_argument('model',type=Path)
    args=p.parse_args()
    run(args.binary,args.model)
