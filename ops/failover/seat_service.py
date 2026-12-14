"""Single resident Rust worker per local validator seat."""
import selectors
import subprocess


class Seat:
    def __init__(self, binary, root, seat):
        if type(seat) is not int or not 0<=seat<12:
            raise ValueError('bad seat')
        self.child=subprocess.Popen([binary,'successor-service',root,str(seat)],
                                    stdin=subprocess.PIPE,stdout=subprocess.PIPE,bufsize=0)

    def close(self):
        self.child.stdin.close()
        try:
            self.child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.child.kill()
            self.child.wait()
        self.child.stdout.close()

    def call(self,action,height,release=0):
        if (action not in ('step','replay') or type(height) is not int or height<=0
                or type(release) is not int or release<0):
            raise ValueError('bad command')
        proc=self.child
        cmd=f'{action} {height} {release}\n'.encode('ascii')
        if proc.stdin.write(cmd)!=len(cmd):
            raise RuntimeError('short control write')
        with selectors.DefaultSelector() as poll:
            poll.register(proc.stdout,selectors.EVENT_READ)
            if not poll.select(timeout=30):
                raise TimeoutError('validator unavailable')
        row=proc.stdout.readline(96)
        if row not in (b'invalid\n',b'done\n',b'need selection\n',b'need prevote\n',b'need precommit\n',b'need cat5\n'):
            raise RuntimeError('validator failed')
        return row.decode('ascii').split()
