"""Place only a host's own four disposable seats in its private staging archive."""
import hashlib, ipaddress, json, os, shutil, ssl, subprocess, sys, tarfile
from pathlib import Path
HERE=Path(__file__).resolve().parent

def split(d, hosts, out):
    if len(hosts)!=3 or len(set(hosts))!=3:
        raise ValueError("provide three different staging addresses")
    for address in hosts:
        ip=ipaddress.IPv4Address(address)
        if ip.is_unspecified or ip.is_multicast or ip.is_loopback:
            raise ValueError("invalid staging endpoint")
    net=d/'net'
    if len(list(net.glob('val-*')))!=12:
        raise ValueError('12-seat disposable build required')
    plan=json.loads((net/'plan.json').read_text())
    if plan.get('fresh') and 'candidate.lock(' in (d/'bin/arq-local-validator/src/quorum.rs').read_text():
        plan['selection']=True
    if plan.get('instant') and (d/'bin/arq-local-validator/src/attest.rs').is_file():
        plan['approvals']=True
    out.mkdir(mode=0o700)
    pins=[]
    certs=[]
    for i in range(12):
        seat=out/f'seat{i}'
        seat.mkdir()
        subprocess.run(['openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256',
                        '-nodes','-days','1','-subj',f'/CN=arq-stage-{i}','-out','peer.pem',
                        '-keyout','peer.key'],cwd=seat,check=True,stderr=subprocess.PIPE)
        pem=(seat/'peer.pem').read_text()
        certs.append(pem)
        pins.append(hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest())
    (out/'trust.pem').write_text(''.join(certs))
    plan.update(bounded=bool(plan.get("joint")),pins=pins,endpoints=[[hosts[i//4],39120+i] for i in range(12)])
    (out/'plan.json').write_text(json.dumps(plan))
    release=d/'target/x86_64-unknown-linux-musl/release'
    for k in range(3):
        with tarfile.open(out/f'host{k}.tgz','w:gz') as bundle:
            if plan.get('fresh'):
                bundle.add(HERE/'proposals.py','proposals.py')
                if plan.get('joint'):
                    for name in ('agreement.py','joint_peer.py','ingress.py','seat_service.py'):
                        bundle.add(HERE/name,name)
                    # Pin only this trial's keys. Never provision the live signer.
                    import coordination
                    code=(HERE/'coordination.py').read_text()
                    assert plan['chain']!=coordination.CHAIN.hex() and plan['committee']!=coordination.SET.hex()
                    code=code.replace(coordination.CHAIN.hex(),plan['chain']).replace(
                        coordination.SET.hex(),plan['committee']).replace('require(height > 4','require(height >= 4')
                    (out/'coordination.py').write_text(code)
                    bundle.add(out/'coordination.py','coordination.py')
                bundle.add(release/'arq-wallet','arq-wallet')
                bundle.add(net/('sender.arqkey' if k==0 else f'sender{k}.arqkey'),'client.arqkey')
            for name in ('arq-node','arq-local-validator'):
                bundle.add(release/name,name)
            for name in ('peer.py','cold.py','fleet_host.py'):
                bundle.add(HERE/name,name)
            for name in ('trust.pem','plan.json'):
                bundle.add(out/name,name)
            for name in (('genesis','public') if plan.get('fresh') else ('genesis','public','bodies')):
                bundle.add(net/name,name)
            for i in range(k*4,k*4+4):
                bundle.add(out/f'seat{i}',f'seat{i}')
                for item in ('blocks','db','vote.arqkey','signer'):
                    bundle.add(net/f'val-{i}'/item,f'seat{i}/val-{i}/{item}')
                bundle.add(net/f'cat{i}/arq-cat5.key',f'seat{i}/arq-cat5.key')
        with tarfile.open(out/f'host{k}.tgz') as bundle:
            keys={p.name for p in bundle if p.name.endswith(('.arqkey','.key'))}
            expected={f'seat{i}/{item}' for i in range(k*4,k*4+4)
                      for item in ('peer.key','arq-cat5.key',f'val-{i}/vote.arqkey')}
            if plan.get('fresh'):
                expected.add('client.arqkey')
                if any(p.name.startswith('bodies/') for p in bundle):
                    raise ValueError('unexpected prior payment')
            if keys!=expected:
                raise ValueError('cross-host material detected')
        print('bundle',k,hashlib.sha256((out/f'host{k}.tgz').read_bytes()).hexdigest())

if __name__=='__main__':
    os.umask(0o077)
    split(Path(sys.argv[1]).resolve(),json.loads(Path(sys.argv[2]).read_text()),Path(sys.argv[3]).resolve())
