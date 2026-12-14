"""Build a 12- or 13-seat fixture in a disposable source tree, never in production."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

SRC = Path(__file__).resolve().parents[2]

def edit(path, changes):
    data = path.read_text()
    for before,after in changes:
        if before not in data:
            raise ValueError(f'incompatible source {path.name}: {before}')
        data=data.replace(before,after)
    path.write_text(data)

def build(work, seats):
    if seats not in (12,13) or 2*seats//3+1!=9:
        raise ValueError("this rehearsal requires nine votes")
    if not __debug__:
        raise RuntimeError('assertions required')
    work.mkdir(mode=0o700)
    src=work/'source'
    src.mkdir()
    for name in ('Cargo.lock','Cargo.toml','rust-toolchain.toml','bin','crates','sdk','contracts',
                 'bridge/native','bridge/burn-verifier','ops/failover','scripts/stress-category5.py'):
        dst=src/name
        dst.parent.mkdir(exist_ok=True,parents=True)
        if (SRC/name).is_dir():
            shutil.copytree(SRC/name,dst,ignore=shutil.ignore_patterns('__pycache__','target','.git'))
        else:
            shutil.copy2(SRC/name,dst)
    # Genesis through height three uses fresh disposable legacy keys. The
    # bootstrap binary has no usable Category 5 roster until fixture generation.
    v=src/'bin/arq-local-validator/src'
    (v/'mainnet/category5-roster.bin').write_bytes(bytes(seats*2656))
    edit(v/'main.rs',[('const N: usize = 4;', f'const N: usize = {seats};'),
                      ('online.len() >= 3','online.len() >= 9')])
    edit(v/'archive.rs',[('+ 20_000','+ 48_000'),('+ 4 * arq_cat5::VOTE_SIZE','+ N * arq_cat5::VOTE_SIZE'),
                         ('(3..=N)','(9..=N)')])
    edit(v/'category5.rs',[('4 * 2656',f'{seats} * 2656'),('seat < 4',f'seat < {seats}'),
                           ('(3..=4)',f'(9..={seats})'),('votes.len() >= 3','votes.len() >= 9')])
    edit(src/'bin/arq-cat5/src/lib.rs',[('ROSTER_SEATS: usize = 4',f'ROSTER_SEATS: usize = {seats}'),
                                       ('seat < 4',f'seat < {seats}'),('must be < 4',f'must be < {seats}')])
    edit(src/'scripts/stress-category5.py',[('seats=range(4)',f'seats=range({seats})'),
          ("write_text('0 1 2 3')","write_text(' '.join(map(str,seats)))"),
          ('ThreadPoolExecutor(4)','ThreadPoolExecutor(len(seats))'),("result['votes']=='4'","result['votes']==str(len(seats))")])
    ops=src/'ops/failover'
    edit(ops/'quorum.rs',[('set.len() < 3','set.len() < 9'),('extra.len() < 3','extra.len() < 9')])
    edit(ops/'build.py',[('for i in range(4):',f'for i in range({seats}):')])
    d=work/'ledger'
    subprocess.run([sys.executable,'-B',ops/'build.py',d],check=True)
    subprocess.run(['cargo','build','--release','--locked','--offline','-p','arq-local-validator','-p','arq-node'],
                   cwd=d,check=True,env={**os.environ,'CARGO_TARGET_DIR':str(d/'target')})

if __name__=='__main__':
    os.umask(0o077)
    build(Path(sys.argv[1]).resolve(),int(sys.argv[2]))
