"""Instrument a disposable copy only. The profiler has a separate image ID."""
from pathlib import Path
import sys,shutil
out=Path(sys.argv[1])
src=Path(__file__).resolve().parent
if out.exists():raise ValueError('scratch destination must be new')
shutil.copytree(src,out)
def change(name,edits):
    p=out/'guest/src'/name
    a=p.read_text()
    for old,new in edits:
        if a.count(old)!=1:raise ValueError(old)
        a=a.replace(old,new)
    p.write_text(a)
change('main.rs',[
('    let row = audit::Keys.verify', '''    let before=env::cycle_count();
    let d=words(Impl::hash_bytes(&body).as_bytes());
    eprintln!("hash {}",env::cycle_count()-before);
    let row = audit::Keys.verify'''),
('        words(Impl::hash_bytes(&body).as_bytes()),','        d,')])
edits=[]
for name in ('ml::paired','slh::verify','ml::legacy'):
    f=out/'guest/src/audit.rs'
    line=next(x for x in f.read_text().splitlines() if name+'(s,' in x and 'domain' not in x)
    edits.append((line,'let start=risc0_zkvm::guest::env::cycle_count();\n'+line+'\neprintln!("'+name+' {}",risc0_zkvm::guest::env::cycle_count()-start);'))
change('audit.rs',edits)
