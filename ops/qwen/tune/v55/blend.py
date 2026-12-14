"""Interpolate only related adapter factors, before the one conversion to Q4."""
from pathlib import Path
import argparse,hashlib,json
import numpy as np
from safetensors.numpy import load_file,save_file

HERE=Path(__file__).resolve().parent

def blend(dest):
    weights={'v51':.40,'v52':.32,'v53':.28}
    parts=[]
    for version,fraction in weights.items():
        d=HERE.parent/version/'candidate'
        p=d/f'arq-gh0st-{version}.safetensors'
        if hashlib.sha256(p.read_bytes()).hexdigest()!=json.loads((d/'manifest.json').read_text())['checkpoint']:
            raise ValueError('incorrect parent')
        parts.append((load_file(str(p)),fraction))
    out={}
    for k,v in parts[0][0].items():
        if any(x[k].shape!=v.shape or x[k].dtype!=v.dtype for x,w in parts):
            raise ValueError(k)
        out[k]=sum(x[k].astype(np.float64)*w for x,w in parts).astype(v.dtype)
    if dest.exists() or len(out)!=96 or any(not np.isfinite(x).all() for x in out.values()):
        raise ValueError('invalid merge')
    save_file(out,str(dest),metadata={'scale':'2'})
    return weights


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('output',type=Path)
    print(json.dumps(blend(p.parse_args().output)))
