"""Bind the published fused proof to an offline block and the historical roster.

The native checks here are essential. The proof alone covers only the SLH hash paths.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import os
import subprocess
import sys

HERE = Path(__file__).resolve().parent
PINS = {
    '100000.commit': '12c727a469cbfa32a7a454ba638861c623a762e70e5dd037df66dd0a1faf3c61',
    'transition.bin': '9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31',
}


def check(data):
    for name, pin in PINS.items():
        if hashlib.sha256((data / name).read_bytes()).hexdigest() != pin:
            raise ValueError('archive mismatch for ' + name)
    env = dict(os.environ, CARGO_NET_OFFLINE='true')
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        for script in ['capture.py', 'fixture.py']:
            subprocess.run([sys.executable, '-B', HERE / script, work, data],
                           env=env, check=True)
        for index in range(8):
            name = f'statement-{index}.bin'
            if (work / name).read_bytes() != (HERE / 'receipts' / name).read_bytes():
                raise ValueError('public statement differs from archived vote ' + name)
    subprocess.run(['bash', HERE / 'verify-full.sh'], env=env, check=True)
    print('Block 100000 only: native certificate, eight public statements and fused hash-path proof passed')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('provide an offline folder with 100000.commit and transition.bin')
    check(Path(sys.argv[1]).resolve())
