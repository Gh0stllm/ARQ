"""Single resident Rust worker per local validator seat."""
import os
import selectors
import subprocess


class Seat:
    def __init__(self, binary, root, seat):
        if type(seat) is not int or not 0<=seat<12:
            raise ValueError('bad seat')
        wait = os.path.isfile('/opt/arq-wa-80520/wait-replay')
        self.child=subprocess.Popen([binary,'successor-service',root,str(seat)],
                                    env=dict(os.environ,ARQ_WAIT_REPLAY='1') if wait else None,
                                    stdin=subprocess.PIPE,stdout=subprocess.PIPE,bufsize=0)

        if wait:
            try:
                with selectors.DefaultSelector() as poll:
                    poll.register(self.child.stdout,selectors.EVENT_READ)
                    if not poll.select(timeout=1200) or self.child.stdout.readline(16)!=b'ready\n':
                        raise RuntimeError('replay incomplete')
            except BaseException:
                self.close()
                raise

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
