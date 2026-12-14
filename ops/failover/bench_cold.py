"""Run on copies of contiguous public certificates in an isolated working directory."""
import itertools, json, lzma, statistics, subprocess, sys, time
from pathlib import Path
from cold import MAX_BLOCK, digest, pack, read_file, restore

def benchmark(src, first, count):
    if count<=0 or not __debug__:
        raise ValueError('positive count and Python assertions required')
    data=[read_file(src/f'{h}.commit',MAX_BLOCK) for h in range(first,first+count)]
    raw=b''.join(data)
    stats=dict(first=first,count=count,raw=len(raw),digest=digest(raw))
    for level in (1,9,19):
        stats[f'zstd_{level}']=len(subprocess.run(['zstd','-q','-T1',f'-{level}','-c'],
              input=raw,capture_output=True,check=True,timeout=120).stdout)
    stats['xz_6']=len(lzma.compress(raw,preset=6))
    sizes=[]
    times=[]
    checks=0
    for offset in range(0,count,16):
        blocks=data[offset:offset+16]
        manifest,parts=pack(first+offset,blocks)
        trusted=digest(manifest)
        sizes.append(len(manifest)+len(parts[0]))
        def verify(shares):
            found=restore(manifest,trusted,shares)
            assert found==dict(enumerate(blocks,first+offset))
        for pair in itertools.combinations(range(4),2):
            t=time.monotonic()
            verify({i:parts[i] for i in pair})
            times.append(time.monotonic()-t)
            checks+=1
        corrupted=bytes([parts[0][0]^1])+parts[0][1:]
        verify({0:corrupted,2:parts[2],3:parts[3]})
        for m,shares in [(manifest,{0:parts[0]}),(manifest,{0:corrupted,1:parts[1]}),
                         (manifest+b' ',dict(enumerate(parts))),
                         (manifest,{1:parts[2],2:parts[1]})]:
            try:
                restore(m,trusted,shares)
            except ValueError:
                continue
            raise AssertionError('invalid recovery accepted')
    stats.update(segments=len(sizes),per_host=sum(sizes),pair_checks=checks,
                 median_restore_ms=round(statistics.median(times)*1000,3),
                 max_restore_ms=round(max(times)*1000,3))
    print(json.dumps(stats,sort_keys=True))

if __name__=='__main__':
    benchmark(Path(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]))
