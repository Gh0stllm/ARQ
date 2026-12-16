"""Package public v13 guest and local prover source in a new scratch directory."""
from pathlib import Path
import sys,re,shutil
base=Path(__file__).resolve().parent
target,out=map(Path,sys.argv[1:3])
mode=sys.argv[3]
if mode not in ('cuda','prove'): raise ValueError('expected cuda or prove')
pin=[3011244620, 3375243290, 3843549096, 2686083534, 3544944819, 177373015, 3701333614, 2021307865]
candidates=[]
for p in target.glob('release/build/helix-genesis-*/out/methods.rs'):
    t=p.read_text()
    if str(pin) in t: candidates.append(t)
if len(candidates)!=1: raise ValueError('expected one matching image, check toolchain')
elf=Path(re.search(r'include_bytes!\("([^"]+)"\)',candidates[0])[1])
src=out/'src'
src.mkdir(parents=True)
shutil.copyfile(elf,src/'guest.elf')
shutil.copyfile(base/'src/layout.rs',src/'layout.rs')
a=(base/'src/main.rs').read_text()
decl='const AHP_FIVE_CHECK_ID:[u32;8]='+str(pin)+';\nconst AHP_FIVE_CHECK_ELF:&[u8]=include_bytes!("guest.elf");'
(src/'main.rs').write_text(a.replace('include!(concat!(env!("OUT_DIR"), "/methods.rs"));',decl))
(out/'Cargo.toml').write_text((base/'Cargo.toml').read_text().split('[build-dependencies]')[0].replace('"client"','"'+mode+'"'))
if mode=='cuda':
    import hashlib
    if hashlib.sha256((src/'guest.elf').read_bytes()).hexdigest()!='8e4d064a4817ea2f567b0d3573140e105ddee6bdc9ef3ae67afcb6af4ce3002b':
        raise ValueError('rebuild the pinned guest before exporting CUDA source')
    shutil.copyfile(base/'cuda.lock',out/'Cargo.lock')
