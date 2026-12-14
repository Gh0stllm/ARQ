"""Package a disposable epoch only. Production files and pins remain unchanged."""
import json,io,sys,tarfile
from pathlib import Path
import fleet_pack,coordination
HERE=Path(__file__).resolve().parent

def pack(build,hosts,output):
    plan=json.loads((build/'net/plan.json').read_text())
    if not plan['joint'] or plan['chain']==coordination.CHAIN.hex() or not plan['fresh']:
        raise ValueError('isolated joint fixture required')
    base=output.with_name(output.name+'-base')
    fleet_pack.split(build,hosts,base)
    output.mkdir(mode=0o700)
    files={'fleet_host.py':HERE/'integration_host.py','fleet.py':HERE.parent/'contabo/fleet.py'}
    for n in ('scheduler','retention','dispatch','peer','ingress','seat_service','agreement'):
        files[n+'.py']=HERE/(n+'.py')
    for n in ('publish','proof_archive','admit','successor_admission'):
        files[n+'.py']=HERE.parent/'public'/(n+'.py')
    for i in range(3):
        name=f'host{i}.tgz'
        with tarfile.open(base/name) as src,tarfile.open(output/name,'w:gz') as dst:
            for e in src:
                if e.name not in files:
                    dst.addfile(e,src.extractfile(e) if e.isfile() else None)
            for filename,path in files.items():
                code=path.read_text()
                # The disposable handover is at height three. The staging
                # service has a private dynamic UID and generates its own config.
                if filename=='scheduler.py':
                    code=code.replace('5 < first','4 <= first').replace('st_uid==0','st_uid==os.getuid()')
                if filename=='proof_archive.py':
                    code=code.replace('first <= 4','first < 4')
                data=code.encode()
                item=tarfile.TarInfo(filename)
                item.size=len(data)
                dst.addfile(item,io.BytesIO(data))

if __name__=='__main__':
    pack(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()),Path(sys.argv[3]))
