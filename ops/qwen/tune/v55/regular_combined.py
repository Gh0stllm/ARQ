"""Reuse the private-network committee with the updated model and test prompts."""
import sys
from pathlib import Path
from test_candidate import HERE, prompts
from bundle_regular import pack
from export_regular import save
from verify_regular import verify


def selected():
    # All new questions plus selected regression checks.
    return [r for r in prompts() if r[0].startswith(('new/', 'fees/', 'v3/probes/guard')) or r[0] in ('v4/unseen/b_gas','v3/holdout/w_balance','v5/check/w_native','v3/holdout/b_release','v5/check/b_deposit','v5/check/w_safe')]


if __name__=='__main__':
    action,filename=sys.argv[1:]
    if action=='pack':
        pack(Path(filename),HERE,selected())
    elif action=='save':
        save(Path(filename),HERE,selected())
    elif action=='verify':
        print(len(verify(HERE/'evidence/committee.jsonl',Path(filename),HERE,selected())))
    else:
        raise ValueError(action)
