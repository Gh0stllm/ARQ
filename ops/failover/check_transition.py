"""Preflight a copied four-seat boundary across the twelve production identities.
No signing command or private input. Snapshot and proof must refer to consecutive heights.
"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile


def roster(exports):
    base=Path(__file__).resolve().parents[2]
    pin=json.loads((base/'ops/failover/standby-roster.json').read_text())
    legacy=(base/'bridge/burn-verifier/src/voting-roster.bin').read_bytes()
    category=(base/'bin/arq-local-validator/src/mainnet/category5-roster.bin').read_bytes()
    for i in (1,2):
        data=(exports/f'public-{i}.bin').read_bytes()
        if len(data)!=4*6562 or hashlib.sha256(data).hexdigest()!=pin['publicExportSha256'][i-1]:
            raise ValueError('wrong public export')
        for j in range(0,len(data),6562):
            legacy+=data[j:j+1953]
            category+=data[j+3906:j+6562]
    return legacy,category


def check(exe, source, exports):
    exe=exe.resolve()
    legacy,category=roster(exports)
    anchor=json.loads((source/'anchor.json').read_text())
    h=anchor['height']+1
    before=(source/'snapshot').read_bytes()
    if hashlib.sha256(before).hexdigest()!=anchor['sha256'] or before[-32:].hex()!=anchor['root']:
        raise ValueError('wrong anchor')
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp)
        genesis=root/'genesis'
        (genesis/'parent').mkdir(parents=True)
        (genesis/'parent/snapshot').write_bytes(before)
        (genesis/'voting.bin').write_bytes(legacy)
        (genesis/'category.bin').write_bytes(category)
        shutil.copytree(source/'public',root/'public')
        cert=genesis/'last.bin'
        shutil.copyfile(source/str(h),cert)
        (root/'val-0/db').mkdir(parents=True)
        (root/'val-0/blocks').mkdir()
        (root/'val-0/db/snapshot').write_bytes(before)
        subprocess.run([exe,'replay',root,'0',cert],check=True,capture_output=True,timeout=30)
        tip=(root/'val-0/db/snapshot').read_bytes()
        (genesis/'checkpoint').mkdir()
        (genesis/'checkpoint/snapshot').write_bytes(tip)
        digest=tip[-32:].hex()
        def run(seat, expected=True, height=h, pin=digest):
            row=subprocess.run([exe,'check-transition',root,str(seat),str(height),pin],
                               text=True,capture_output=True,timeout=30)
            if expected:
                if row.returncode or row.stdout.strip()!=f'seat={seat} checkpoint={h} root={digest} sealed=false activated=false':
                    raise RuntimeError(row.stderr or row.stdout)
            elif row.returncode!=1 or row.stdout:
                raise RuntimeError('invalid input accepted or process crashed')
        for seat in range(12):
            if seat:
                db=root/f'val-{seat}/db'
                db.mkdir(parents=True)
                (db/'snapshot').write_bytes(tip)
            run(seat)
        run(12,False)
        run(1,False,h+1)
        run(2,False,h,'00'*32)
        for path in [cert,genesis/'voting.bin',genesis/'category.bin',genesis/'parent/snapshot',
                     genesis/'checkpoint/snapshot',root/'val-11/db/snapshot']:
            raw=path.read_bytes()
            path.write_bytes(raw[:-1]+bytes([raw[-1]^1]))
            run(11,False)
            path.write_bytes(raw)
        if list(root.glob('val-*/handover*')) or list(root.glob('val-*/signer')):
            raise RuntimeError('unexpected signing state')
        print(json.dumps(dict(height=h,root=digest,verified=12,rejected=9,sealed=False)))


if __name__=='__main__':
    check(*map(Path,sys.argv[1:]))
