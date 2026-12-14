"""Install the pinned GGUF images in a read-only production cache. No ledger writes."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import tempfile

PINS = {
 'gemma': ('gemma-3-4b-it-GGUF','gemma-3-4b-it-Q4_K_M.gguf','5a3566e716d80f709ed7b79817eaf7733d2a1fce',
           2489894016,'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19'),
 'phi': ('Phi-4-mini-instruct-GGUF','Phi-4-mini-instruct-Q4_K_M.gguf','78eb92a46fc37e6b524df991ed9aca9bc6aa7b80',
         2491874272,'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a')
}
ROOT = Path('/opt/arq-models-v1')


def verify(file, size, digest):
    if file.is_symlink() or not file.is_file() or file.stat().st_size != size:
        raise ValueError('wrong image size or type')
    with file.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=digest:
            raise ValueError('wrong image digest')


def install(name):
    repo, filename, rev, size, digest = PINS[name]
    target = ROOT/(name+'.gguf')
    local = Path('/opt/arq-studio/model.gguf')
    if not target.exists():
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            file=Path(tmp)/'download'
            if local.is_file() and local.stat().st_size==size:
                verify(local,size,digest)
                subprocess.run(['cp','--reflink=auto',local,file],check=True)
            else:
                url=f'https://huggingface.co/unsloth/{repo}/resolve/{rev}/{filename}'
                subprocess.run(['curl','-q','-fsSL','--proto','=https','--max-filesize',str(size),
                                '--connect-timeout','10','--max-time','480','--retry','2',
                                '--limit-rate','30M','-o',str(file),url],check=True)
            verify(file,size,digest)
            file.chmod(0o444)
            os.link(file,target)
    verify(target,size,digest)
    print(json.dumps(dict(name=name,sha256=digest,bytes=size)),flush=True)


if __name__=='__main__':
    os.umask(0o077)
    ROOT.mkdir(exist_ok=True)
    if ROOT.is_symlink() or ROOT.stat().st_uid!=0 or ROOT.stat().st_mode&0o022:
        raise RuntimeError('invalid model cache')
    ROOT.chmod(0o755)
    for name in PINS:
        install(name)
