"""Fetch a pinned non-executable GGUF for optional execution-layer chat only."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def fetch(name, folder):
    repo, revision, file, size, sha = json.loads(
        Path(__file__).with_name('execution-images.json').read_bytes())[name]
    dest = folder/(name+'.gguf')
    if dest.is_symlink():
        raise ValueError('symlink')
    if dest.exists():
        with dest.open('rb') as f:
            if dest.stat().st_size == size and hashlib.file_digest(f,'sha256').hexdigest()==sha:
                return
        raise ValueError('existing image mismatch')
    with tempfile.TemporaryDirectory(dir=folder) as work:
        path = Path(work)/'image'
        subprocess.run(['curl','-fsSL','--retry','2','--limit-rate','12M','--max-time','1000',
                        '--proto','=https','--proto-redir','=https','--max-filesize',str(size),
                        '-o',str(path),f'https://huggingface.co/{repo}/resolve/{revision}/{file}'],check=True)
        with path.open('rb') as f:
            if path.stat().st_size!=size or hashlib.file_digest(f,'sha256').hexdigest()!=sha:
                raise ValueError('download mismatch')
        path.chmod(0o444)
        path.rename(dest)


if __name__=='__main__':
    fetch(sys.argv[1],Path('/opt/arq-execution-images'))
