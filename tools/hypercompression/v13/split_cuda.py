"""Make a disposable build copy of pinned Keccak kernels, splitting only between functions."""
from pathlib import Path
import re, shutil, sys
src,dest = map(Path,sys.argv[1:])
if src.name!='risc0-circuit-keccak-sys-4.2.0':raise ValueError(src)
shutil.copytree(src,dest)
folder=dest/'kernels/cuda'
files=sorted(folder.glob('eval_check_?.cu'))
if len(files)!=5:raise ValueError('unexpected CUDA source set')
for f in files:
    s=f.read_bytes()
    offsets=[m.start() for m in re.finditer(rb'^__device__ FpExt',s,re.M)]
    end=s.rindex(b'} // namespace risc0::circuit::keccak::cuda')
    header,tail=s[:offsets[0]],s[end:]
    offsets.append(end)
    parts=[]
    for i,(start,stop) in enumerate(zip(offsets,offsets[1:])):
        body=s[start:stop]
        if not body.rstrip().endswith(b'}'):raise ValueError('partial function')
        p=folder/f'{f.stem}_part{i:02}.cu'
        p.write_bytes(header+body+tail)
        parts.append(p.read_bytes()[len(header):-len(tail)])
    if header+b''.join(parts)+tail!=s:raise ValueError('changed translation unit')
    f.unlink()
    print(f.name,len(parts),'functions preserved')
