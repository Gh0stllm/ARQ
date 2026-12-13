"""Make a fresh disposable Category 5 ledger and pin a separate trial model."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys

here = Path(__file__).resolve().parent
repo = here.parents[2]
consensus = here.parent / 'consensus'
old = 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'


def build(work, image):
    if not __debug__ or work.exists() or image.stat().st_size != 1107409472:
        raise ValueError('fresh private directory and original GGUF layout required')
    os.umask(0o077)
    work.mkdir(mode=0o700)
    chunks = []
    digest = hashlib.sha256()
    with image.open('rb') as f:
        while data := f.read(32*1024*1024):
            digest.update(data)
            chunks.append(hashlib.sha3_256(data).hexdigest())
    new = digest.hexdigest()
    if new == old or len(chunks) != 34:
        raise ValueError('wrong trial model')
    runpy.run_path(str(repo/'scripts/stress-category5.py'))['bench'](work, 0, export=True)
    state = work/'crates/state/src'
    src = state/'qwen_execution.rs'
    if src.read_text().count(old) != 1:
        raise ValueError('original pin changed')
    src.write_text(src.read_text().replace(old, new))
    (state/'qwen_chunks.txt').write_text('\n'.join(chunks)+'\n')
    spec = importlib.util.spec_from_file_location('fixture_builder', consensus/'build.py')
    builder = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(builder)
    target = builder.build(work, portable=True)
    builder.pack(work, target)
    subprocess.run(['rustc','--edition','2021','-O','-Ctarget-cpu=x86-64-v3','--target',target,
                    '-Clinker=rust-lld','crates/state/src/portable/kernel.rs','-o','kernel'],
                   cwd=work,check=True)
    print(json.dumps(dict(model=new, chunks=len(chunks))))


if __name__ == '__main__':
    build(*[Path(x).resolve() for x in sys.argv[1:]])
