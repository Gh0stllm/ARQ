"""Build a fresh isolated network for the 20-token kernel. The bundle contains private trial keys."""
import sys,subprocess,os
from pathlib import Path
here=Path(__file__).resolve().parent
repo=here.parents[2]
sys.path.insert(0,str(here.parent/'consensus'))
import importlib.util
spec=importlib.util.spec_from_file_location('fixture_builder',here.parent/'consensus/build.py')
builder=importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
d=Path(sys.argv[1]).resolve()
if d.exists():
    raise ValueError('use a new directory per ledger')
target=builder.build(d,portable=True)
builder.pack(d,target)
subprocess.run(['rustc','--edition','2021','-O','-Ctarget-cpu=x86-64-v3','--target',target,'-Clinker=rust-lld',
    'crates/state/src/portable/kernel.rs','-o',str(d/'kernel')],cwd=repo,check=True)
