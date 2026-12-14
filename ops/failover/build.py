"""Build only in a fresh private directory. The archive contains disposable secrets."""
from pathlib import Path
import json, os, runpy, shutil, struct, subprocess, sys, tarfile, hashlib

HERE = Path(__file__).resolve().parent
TARGET = 'x86_64-unknown-linux-musl'
def prepare(d, count):
    if not __debug__:
        raise RuntimeError("Assertions required")
    d.mkdir(mode=0o700)
    runpy.run_path(str(HERE.parents[1]/'scripts/stress-category5.py'))['bench'](d, 0, export=True)
    net = d/'net'
    info = json.loads((net/'fixture.json').read_text())
    bodies = net/'bodies'
    bodies.mkdir()
    shutil.copyfile(net/'activation', bodies/'4')
    nonce = 4
    for h in range(5, count+4):
        n = h % 3 + 1
        data = bytearray(b'ARQ_TRANSFER_BATCH_V1') + bytes([n])
        for j in range(n):
            path = net/f'transfer-{nonce}'
            subprocess.run([d/'target/release/arq-wallet','sign',net/'sender.arqkey',
                info['chain'], info['sender'], str(nonce),'0',str(h),'7000','1',path,
                'transfer',info['receiver'],'1'],check=True,stdout=subprocess.DEVNULL)
            raw = path.read_bytes()
            data += struct.pack('<I',len(raw)) + raw
            nonce += 1
        (bodies/str(h)).write_bytes(data)
    info['schedule'] = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in bodies.iterdir()}
    (net/'plan.json').write_text(json.dumps(info, sort_keys=True))
    print("Prepared private chain",info['chain'],flush=True)

def compile_trial(d):
    net = d/'net'
    src = d/'bin/arq-local-validator/src'
    info = json.loads((net/'plan.json').read_text())
    if info['chain'] not in (src/'category5.rs').read_text():
        raise ValueError('wrong build directory')
    (src/'schedule.bin').write_bytes(b''.join(hashlib.sha3_256((net/'bodies'/str(h)).read_bytes()).digest()
                                             for h in range(4,len(info['schedule'])+4)))
    shutil.copyfile(HERE/'quorum.rs',src/'quorum.rs')
    path = src/'main.rs'
    code = path.read_text()
    if 'mod quorum;' not in code:
        marker = 'let args: Vec<_> = std::env::args().skip(1).collect();'
        assert code.count(marker) == 1
        path.write_text(code.replace('mod recovery;', 'mod recovery;\nmod quorum;').replace(marker,marker+'''
    if let [cmd, seat, height] = args.as_slice() && cmd == "drive" {
        return quorum::drive(seat.parse()?,height.parse()?);
    }'''))
        path = src/'category5.rs'
        path.write_text(path.read_text().replace('    fn local_vote(', '    pub(super) fn local_vote(')
                        .replace('    fn verify(', '    pub(super) fn verify('))
    env = {**os.environ, 'CARGO_TARGET_DIR':str(d/'target'),
           'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld'}
    subprocess.run(['cargo','build','--locked','--offline','--release','--target',TARGET,
                    '-p','arq-local-validator','-p','arq-node'],cwd=d,env=env,check=True)
    out = d/'target'/TARGET/'release'
    with tarfile.open(d/'trial.tgz','w:gz') as bundle:
        for f in ['arq-local-validator','arq-node']:
            bundle.add(out/f,f)
        for item in ['plan.json','public','genesis','bodies']:
            bundle.add(net/item,item)
        for i in range(4):
            for item in ('db','signer','vote.arqkey','blocks'):
                bundle.add(net/f'val-{i}'/item,f'seat{i}/val-{i}/{item}')
            bundle.add(net/f'cat{i}/arq-cat5.key',f'seat{i}/arq-cat5.key')

if __name__ == '__main__':
    os.umask(0o077)
    work = Path(sys.argv[1]).resolve()
    if '--rebuild' not in sys.argv:
        prepare(work,120)
    compile_trial(work)
