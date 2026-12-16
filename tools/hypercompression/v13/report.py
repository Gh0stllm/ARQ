"""Generate a table after checking receipts against the trusted image and archive."""
import json
import sys
from pathlib import Path
from verify_run import run

client,archive,folder=map(lambda arg:Path(arg).resolve(strict=True),sys.argv[1:])
run(client,archive,folder)
rows=list(map(json.loads,(folder/'jobs.jsonl').read_text().splitlines()))
lines=['# Helix v13 on B300','','Verified samples only. The full-history receipt remains outstanding. The first three blocks predate the paired signature requirement. The CUDA prover uses a RISC Zero succinct receipt with host orchestration. It does not provide Category 5 proof soundness.','','| Range | Job | User cycles | Total cycles | Prove and check (s) | Recheck (s) | Bytes |','|---|---|---:|---:|---:|---:|---:|']
for r in rows:
    a,b=r['first'],r['last']
    url=f"receipts/{r['label']}/v13-{a}-{b}.stark"
    lines.append(f"| [{a}–{b}]({url}) | {r['mode']} | {r['user_cycles']:,} | {r['total_cycles']:,} | {r['prove_wall_s']:.3f} | {r['verify_wall_s']:.3f} | {r['receipt_bytes']:,} |")
lines+=['','Prove and check measures wall time for a single prover process, including input checks and receipt validation. Each join assumes both child files already exist. Recheck runs a fresh process. Every published receipt also passed an independent Mac check, including rejection of altered copies, trailing bytes and partial roots submitted as full history. [Exact results and hashes](receipts/jobs.jsonl).','']
for label in ('early','paired'):
    group=[r for r in rows if r['label']==label]
    direct=[r for r in rows if r['label']==label+'-direct']
    if not direct:continue
    x=sum(r['prove_wall_s']+r['verify_wall_s'] for r in group)
    y=direct[0]['prove_wall_s']+direct[0]['verify_wall_s']
    lines.append(f"Blocks {direct[0]['first']}–{direct[0]['last']} took {x:.3f} s using the tree including children and {y:.3f} s as a direct batch, including all process rechecks. Tree time divided by batch time was {x/y:.3f}×.\n")
Path('B300.md').write_text('\n'.join(lines)+'\n')
