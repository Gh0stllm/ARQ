"""Exercise the exact published receipt verifier without writing into the source set."""
import sys, subprocess, tempfile, os, json
from pathlib import Path

verify, src = map(lambda p: Path(p).resolve(), sys.argv[1:])
names = ['range-%d.stark' % i for i in range(1,11)]
raw = [(src / n).read_bytes() for n in names]
checks = {}
def check(label, rs, ok=False, dev=False):
    with tempfile.TemporaryDirectory() as tmp:
        for name, data in zip(names, rs):
            if data is not None:
                (Path(tmp) / name).write_bytes(data)
        env = dict(os.environ)
        if dev:
            env['RISC0_DEV_MODE'] = '1'
        result = subprocess.run([str(verify),tmp],capture_output=True,env=env,timeout=45)
        if (result.returncode == 0) != ok or result.returncode < 0:
            raise RuntimeError(label)
        checks[label] = 'accepted' if ok else 'rejected'
check('unaltered',raw,True)
check('swapped',raw[1::-1]+raw[2:])
check('duplicate',[raw[1]]+raw[1:])
check('missing',raw[:7]+[None]+raw[8:])
check('truncated',[raw[0][:-1]]+raw[1:])
check('trailing',[raw[0]+b'x']+raw[1:])
check('oversize',[bytes(5000001)]+raw[1:])
check('developer_mode',raw,dev=True)
for i in [64,len(raw[0])//2,len(raw[0])-1]:
    b=bytearray(raw[0])
    b[i]^=1
    check('bit_flip_%d'%i,[b]+raw[1:])
print(json.dumps(checks,indent=2))
