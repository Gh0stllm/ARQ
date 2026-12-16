"""Instrument a disposable v11 native verifier, exporting only validated WOTS layers."""
from pathlib import Path
import subprocess,sys,os,hashlib,shutil
source=Path(__file__).resolve().parents[1]/'v11'
work,data=map(lambda a: Path(a).resolve(),sys.argv[1:])
def checked(p,digest):
    b=p.read_bytes()
    if hashlib.sha256(b).hexdigest()!=digest:raise ValueError(p)
    return b
commit=data/'100000.commit'
checked(commit,'12c727a469cbfa32a7a454ba638861c623a762e70e5dd037df66dd0a1faf3c61')
target=work/'capturer'
for f in ['Cargo.lock','Cargo.toml','src/main.rs','src/audit.rs','src/ml.rs','src/slh.rs']:
    p=target/f
    p.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source/('guest' if f in ['src/audit.rs','src/ml.rs','src/slh.rs'] else 'native')/f,p)
subprocess.run([sys.executable,source/'tables.py',data/'transition.bin',target/'src'],check=True)
p=target/'src/slh.rs'
s=p.read_text()
anchor='        let x = shake(&[seed, &address(layer, tree, 1, leaf, 0, 0), &chains]);'
if s.count(anchor)!=1:raise ValueError('instrumentation point')
p.write_text(s.replace(anchor,'''        if ctx==b"ARQ_CAT5_BLOCK_V1" {
            use std::io::Write;
            let mut file=std::fs::OpenOptions::new().create(true).append(true).open("sample.tmp").unwrap();
            for b in [&[seat as u8][..],seed,&address(layer,tree,0,leaf,0,0),&node,&sig[pos..pos+2144],&chains] {
                file.write_all(b).unwrap();
            }
        }
'''+anchor))
tmp=work/'sample.tmp'
if tmp.exists():raise ValueError('stale capture')
subprocess.run(['cargo','run','--release','--offline','--locked','--manifest-path',target/'Cargo.toml','--',data/'transition.bin','sample','100000:'+str(commit)],cwd=work,check=True)
b=tmp.read_bytes()
if len(b)!=4385*8*8:raise ValueError('unexpected WOTS count')
print('capture',len(b),hashlib.sha256(b).hexdigest())
tmp.replace(work/'sample.bin')
