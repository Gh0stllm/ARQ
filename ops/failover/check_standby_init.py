"""Test one-time journal creation using public keys in temporary directories."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import sys


def run(executable, exports):
    if not __debug__:
        raise RuntimeError('assertions required')
    for group in (1,2):
        with TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            start=group*4
            path=root/'start'
            path.write_text(str(start))
            records=(exports/f'public-{group}.bin').read_bytes()
            for i in range(4):
                data=records[i*6562:(i+1)*6562]
                base=root/f'seat-{start+i}'
                (base/'category').mkdir(parents=True)
                (base/'vote.pub').write_bytes(data[:1953])
                (base/'peer.pub').write_bytes(data[1953:3906])
                (base/'category/key.pub').write_bytes(data[3906:])

            def execute(command, ok):
                result=subprocess.run([executable,command,root,exports],
                                      text=True,capture_output=True,timeout=10)
                assert (result.returncode==0)==ok, result.stderr
                return result.stdout

            assert 'initialized=false' in execute('check-standby',True)
            path.write_text('0')
            execute('initialize-standby',False)
            path.write_text(str(start))
            pub=base/'category/key.pub'
            saved=pub.read_bytes()
            pub.write_bytes(saved[:-1]+bytes([saved[-1]^1]))
            execute('initialize-standby',False)
            assert not (root/'journals.created').exists()
            pub.write_bytes(saved)
            assert 'initialized=true' in execute('initialize-standby',True)
            assert 'initialized=true' in execute('check-standby',True)
            execute('initialize-standby',False)
            decision=base/'signer/decision'
            decision.write_bytes(decision.read_bytes()[:-1])
            execute('check-standby',False)
            (base/'signer').rename(base/'lost')
            execute('check-standby',False)
            execute('initialize-standby',False)
            print('checked standby group',group)


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
