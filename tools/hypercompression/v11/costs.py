"""Compare recorded proof times, without treating projections as receipts."""
import json,sys,hashlib
from pathlib import Path
rate=4.404
rows=json.loads(Path(sys.argv[1]).read_text())
files=Path(sys.argv[2])
jobs={}
def usd(seconds):
    return seconds*rate/3600
def cost(t):
    return f'${usd(t):.5f}'
print('| Heights | Operation | Guest cycles | Seconds | H100 equivalent | Receipt bytes |')
print('|---|---|---:|---:|---:|---:|')
for row in rows:
    a,b=row['first'],row['last']
    raw=(files/f'v11-{a}-{b}.stark').read_bytes()
    if (a,b) in jobs or len(raw)!=row['receipt_bytes'] or hashlib.sha256(raw).hexdigest()!=row['sha256']:
        raise ValueError((a,b))
    s=row['prove_and_check']
    if not s.endswith('s') or s.endswith('ms'): raise ValueError(s)
    t=float(s[:-1])
    jobs[a,b]=t
    typ='Certificate' if a==b else 'Merge'
    name=f'{a:,}' if a==b else f'{a:,}–{b:,}'
    print(f"| {name} | {typ} | {row['guest_cycles']:,} | {t:.3f} | {cost(t)} | {len(raw):,} |")
print()
def leaf(h):return jobs[h,h]
for a,b in jobs:
    if a!=b:
        t=sum(s for (l,r),s in jobs.items() if a<=l<=r<=b)
        print(f'* {a:,}–{b:,} including child proofs took {t:.3f} seconds ({cost(t)}).')
if len(sys.argv)>3:
    v10=float(sys.argv[3])
    print(f'* On block 100,000 the v10 control took {v10:.3f} seconds ({cost(v10)}). The observed speedup was {v10/leaf(100000):.2f}× ({100*(1-leaf(100000)/v10):.2f}% lower time cost).')
if (79124,79125) in jobs:
    merges=[v for (a,b),v in jobs.items() if a!=b]
    old_times=[t for (a,b),t in jobs.items() if a==b and 4<=a<79125]
    old=sum(old_times)/len(old_times)
    new_times=[t for (a,b),t in jobs.items() if a==b and a>79125]
    new=sum(new_times)/len(new_times)
    budget=leaf(1)+leaf(2)+leaf(3)+79121*old+leaf(79125)+20875*new
    combine=99999*sum(merges)/len(merges)
    print(f'\nIllustrative single-GPU scenario using observed mean times per era and {len(merges)} merges')
    for name,t in [('100,000 leaves',budget),('99,999 merges',combine),('Combined',budget+combine)]:
        print(f'* {name} ≈ {t/3600:,.1f} GPU-hours, ${usd(t):,.0f}')
