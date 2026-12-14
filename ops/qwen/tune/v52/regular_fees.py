"""Reuse the private-network committee with the updated model and test prompts."""
import sys
from pathlib import Path
from evaluate_fees import HERE, cases
from bundle_regular import pack
from export_regular import save
from verify_regular import verify


def selected():
    # Nine targeted fee prompts, sixteen earlier checks and two additional Guard questions.
    return cases()[:25]+[row for row in cases() if row[0].startswith('v3/probes/')][:2]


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
