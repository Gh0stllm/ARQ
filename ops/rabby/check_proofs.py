"""Test a disposable copy of the public snapshot and finality certificate."""
from pathlib import Path
import subprocess, shutil, tempfile, json, time, struct

def run(view):
    return subprocess.run(['./rabby-view',str(view),'voting.bin'],capture_output=True,text=True,timeout=8)

def check():
    source=Path('/var/lib/arq-public/view')
    with tempfile.TemporaryDirectory() as tmp:
        view=Path(tmp)
        (view/'archives').mkdir()
        for _ in range(12):
            head=json.loads((source/'head.json').read_text())
            h=head['height']
            shutil.copyfile(source/'snapshot',view/'snapshot')
            file=view/'archives'/f'{h}.commit'
            shutil.copyfile(source/'archives'/file.name,file)
            if json.loads((source/'head.json').read_text())==head: break
            time.sleep(.2)
        result=run(view)
        assert result.returncode==0, result.stderr
        header,*rows=result.stdout.splitlines()
        assert header.split()[:2]==[str(h),head['root']] and rows
        print('Verified height',h,'addresses',len(rows),'seats',header.split()[-1],flush=True)
        data=file.read_bytes()
        start=39+struct.unpack_from('<I',data,35)[0]
        count=start+1+data[start]*3312
        width=34622
        assert len(data)==count+1+width*data[count]
        def reject(label,damaged):
            file.write_bytes(damaged)
            r=run(view)
            assert r.returncode and not r.stdout,label
            print('Rejected',label)
        for name,i in [('body',39),('legacy precommit',start+70),('ML-DSA-87',count+1+203),
                       ('SLH-DSA-SHAKE-256s',-1),('wrong root',count+1+165),('wrong height',19)]:
            raw=bytearray(data)
            raw[i]^=1
            reject(name,raw)
        reject('duplicate seat',data[:-width]+data[count+1:count+1+width])
        reject('two seats',data[:count]+bytes([2])+data[count+1:count+1+2*width])
        reject('trailing bytes',data+b'!')
        if data[count]==4:
            file.write_bytes(data[:count]+bytes([3])+data[count+1:-width])
            assert run(view).returncode==0
            print('Verified three-seat certificate')
        file.write_bytes(data)
        snap=view/'snapshot'
        raw=bytearray(snap.read_bytes())
        raw[-1]^=1
        snap.write_bytes(raw)
        r=run(view)
        assert r.returncode and not r.stdout
        print('Rejected changed snapshot')
if __name__=='__main__':
    if not __debug__: raise RuntimeError('assertions required')
    check()
