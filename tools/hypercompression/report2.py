"""Validate AHP2 exports and generate an offline fee comparison."""
import base64
import hashlib
import json
from pathlib import Path
import struct
import sys
import bitcoin_cost
import tree2


def unpack(path,dest):
    samples = {}
    index = None
    with path.open() as f:
        for line in f:
            if line.startswith('INDEX '):
                index = base64.b64decode(line.split()[1],validate=True)
            elif line.startswith('PROOF '):
                _,h,proof = line.split()
                samples[int(h)] = bytes.fromhex(proof)
    report = json.loads(line)
    root = bytes.fromhex(report['root'])
    tree2.require(len(index)==report['index_bytes'] and tree2.read_index(index)==root)
    tree2.require(tree2.HEADER.unpack_from(index)[2]==report['last']==report['openings'])
    checked = []
    for h,proof in samples.items():
        src = dest/f'{h}.commit'
        if src.is_file():
            raw = src.read_bytes()
            tree2.verify(root,report['last'],h,raw,proof)
            checked.append(h)
        (dest/f'{h}.proof').write_bytes(proof)
    (dest/'history.ahp2m').write_bytes(index)
    report['explorer_checks'] = checked
    report['index_sha512'] = hashlib.sha512(index).hexdigest()
    return report


def compare(report,audit):
    end = report['last']
    tree2.require(report['first']==audit['first']==1 and end==audit['last'])
    tree2.require(report['audit']==audit['audit'] and report['votes']==audit['paired_votes'])
    tree2.require(audit['counts']=={'legacy':3,'ok':end-3} and not audit['errors'])
    tree2.require(report['published_checksums']==end-154)
    root = bytes.fromhex(report['root'])
    checkpoint = b'AH2'+struct.pack('<Q',end)+hashlib.sha512(b'ARQ-AHP2-ANCHOR'+root).digest()
    raw = report['raw']
    q = {k:bitcoin_cost.quote(v) for k,v in {
        'original':raw,'archive':report['packed'],'index':report['index_bytes'],
        'target_only':raw//10000}.items()}
    return dict(compression=report,certificate_audit=audit,fees=q,
                checkpoint_data_hex=checkpoint.hex(),checkpoint_vB=q['index']['checkpoint_vbytes'])


if __name__=='__main__':
    data = unpack(Path(sys.argv[1]),Path(sys.argv[2]))
    if len(sys.argv)>3:
        data = compare(data,json.loads(Path(sys.argv[3]).read_text()))
    print(json.dumps(data,indent=2))
