"""Offline size model only. No transaction construction or signing."""
import argparse
import json
from math import ceil

CHUNK = 390000


def vbytes(base, witness):
    return (4*base+witness+3)//4


def pair(n):
    # One Taproot input and one Taproot output per tx, exact funding.
    # 94 = version, counts, outpoint/empty script/sequence, output, locktime.
    commit = vbytes(94, 2+1+65)
    # <pubkey> CHECKSIG FALSE IF <32 metadata bytes> <payload pushes> ENDIF
    # Charge 3 bytes for every push, conservative for short final pushes.
    script = 34+2+33+n+3*ceil(n/520)+1
    witness = 2+1+65+5+script+34
    if not 0 < n <= CHUNK or 94*4+witness > 400000:
        raise ValueError('invalid chunk')
    return commit+vbytes(94, witness)


def quote(size, rates=(1, 5, 10)):
    if size <= 0:
        raise ValueError('empty')
    q, r = divmod(size, CHUNK)
    total = q*pair(CHUNK)+(pair(r) if r else 0)
    # 75-byte data push (3-byte tag, uint64 height, 64-byte digest).
    anchor = vbytes(94+8+1+1+1+75, 2+1+65)
    return dict(payload_bytes=size, pairs=q+bool(r), vbytes=total,
                checkpoint_vbytes=anchor,
                sats_by_sat_vB={rate: ceil(total*rate) for rate in rates})


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('size', type=int)
    print(json.dumps(quote(p.parse_args().size), indent=2))
