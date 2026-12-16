"""Require a successful control and actual guest failure for mutations."""
import subprocess
import sys
from pathlib import Path
from extract import extract


def check(binary,view):
    data=extract(view,100000,0)
    for name,pos in [('control',None),('ML-DSA',31872+203),('SLH-DSA',31872+4830),
                     ('seat',31872+202),('public roster',2),('message',31872+161)]:
        test=bytearray(data)
        if pos is not None:
            test[pos]^=1
        p=subprocess.run([binary,'execute','unused'],input=test,capture_output=True,timeout=80)
        if pos is None:
            if p.returncode!=0 or b'execution only:' not in p.stdout:
                raise RuntimeError(p.stderr[:600])
            print('control:',p.stdout.decode().strip())
        else:
            msg=p.stderr.decode(errors='replace')
            if p.returncode==0 or not any(tag in msg for tag in
                    ('GuestPanic','Guest panicked','assertion failed','guest panicked','Guest exited with','Halted(1)')):
                raise RuntimeError(msg[:600])
            print(name,'rejected',flush=True)


if __name__=='__main__':
    check(Path(sys.argv[1]).resolve(),Path(sys.argv[2]))
