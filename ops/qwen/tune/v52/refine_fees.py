from fees import HERE, dataset
import argparse
from pathlib import Path
from refine import run

PARENT='7e9906499388ea3776aaab2e667d85f710674f11edb15507358b1c193f2655e1'
RATE=0.000045

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for key in ('base','lib','tokenizer','output'):
        parser.add_argument(key,type=Path)
    run(parser.parse_args(),source=HERE.parent/'v51/candidate/arq-gh0st-v51.safetensors',
        digest=PARENT,examples=dataset,rate=RATE,epochs=1)
