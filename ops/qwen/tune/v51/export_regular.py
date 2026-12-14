"""Only the public keys, receipts and reviewed synthetic inputs leave staging."""
from pathlib import Path
import json
import sys
from compare import HERE, suite


def save(file,output=HERE,checks=None):
    rows=list(map(json.loads,file.read_text().splitlines()))
    if len(rows)!=(29 if checks is None else len(checks)+1) or set(rows[0])!={'event','chain','model','runtime','keys'}:
        raise ValueError('incomplete or invalid rehearsal')
    folder=output/'evidence'
    certs=bytearray()
    for row,(key,q,_) in zip(rows[1:],(suite()[:28] if checks is None else checks),strict=True):
        if set(row)!={'event','case','request','result','root','seconds','certificate'} or row['case']!=key:
            raise ValueError(key)
        if set(row['request'])!={'session','index','parent','prompt','model_sha256','runtime_sha256',
                                'parameters','sources','nonce','anchor'} or q not in row['request']['prompt']:
            raise ValueError('unexpected question')
        cert=bytes.fromhex(row.pop('certificate'))
        row['certificate_bytes']=len(cert)
        certs.extend(cert)
    (folder/'regular-certificates.bin').write_bytes(certs)
    (folder/'committee.jsonl').write_text(''.join(json.dumps(row)+'\n' for row in rows))


if __name__=='__main__':
    save(Path(sys.argv[1]))
