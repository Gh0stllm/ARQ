"""Serialize bridge proofs for one gas wallet across worker restarts."""
import fcntl
from pathlib import Path
import subprocess
import sys

cert, wire, state, key, recipient, units = sys.argv[1:]
directory = Path(state)
directory.mkdir(mode=0o700, parents=True, exist_ok=True)
with (directory / "relayer.lock").open("a") as lock:
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit(0)
    script = Path(__file__).with_name("relay-return.mjs")
    subprocess.run(["node", str(script), cert, wire, state, key, recipient, units],
                   check=True, pass_fds=(lock.fileno(),))
