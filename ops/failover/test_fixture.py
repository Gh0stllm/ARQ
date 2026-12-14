"""Offline native voting check using only a fresh disposable fixture.
Shares signed files to isolate vote counting from transport and slot timing.
"""
import concurrent.futures, json, os, shutil, subprocess, sys, tempfile
from pathlib import Path

def run(ledger):
    if not __debug__:
        raise ValueError('assertions required')
    net=ledger/'net'
    profile=json.loads((net/'plan.json').read_text())
    total=len(list(net.glob('val-*')))
    limit=profile.get('voting_threshold',9)
    assert (total,limit) in ((12,8),(12,9),(13,9))
    assert profile['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    binary=ledger/'target/release/arq-local-validator'
    with tempfile.TemporaryDirectory() as tmp, concurrent.futures.ThreadPoolExecutor(4) as pool:
        stage=Path(tmp)
        for name in ['genesis','public']+[f'val-{i}' for i in range(total)]:
            shutil.copytree(net/name,stage/name)
        def invoke(i,*args):
            return subprocess.check_output([binary,*map(str,args)],cwd=stage,
                env={**os.environ,'CREDENTIALS_DIRECTORY':str(net/f'cat{i}')},
                text=True,timeout=30).strip()
        for h in range(4,7):
            bus=stage/'rounds'/str(h)
            bus.mkdir(parents=True)
            shutil.copyfile(net/'bodies'/str(h),bus/'candidate.tx')
            excluded=set(range(4*(h-4),4*(h-3)))
            members=[i for i in range(total) if i not in excluded]
            if len(members)<limit:
                members.append(min(excluded))
            assert len(members)==limit
            def drive(i):
                return invoke(i,'drive',i,h)
            for _ in range(2):
                assert set(pool.map(drive,members[:-1]))=={'need prevote'}
            assert not list(bus.glob('resume-*-precommit'))
            assert not list(bus.glob('resume-*-cat5'))
            assert not list(stage.glob(f'val-*/blocks/{h}'))
            complete=set()
            for _ in range(6):
                missing=[i for i in members if i not in complete]
                if not missing:
                    break
                for seat,result in zip(missing,pool.map(drive,missing)):
                    if result.startswith('done '):
                        assert result.split()[-2:]==[str(limit)]*2
                        complete.add(seat)
            assert len(complete)==limit
            archive=stage/f'val-{members[0]}/blocks/{h}'
            for seat in set(range(total))-complete:
                invoke(seat,'replay-round','.',seat,archive,bus)
            print(f'height {h}: {limit-1} stopped, {limit} committed both quorums, {total-limit} replays',flush=True)
        audits=list(pool.map(lambda i:invoke(i,'audit-seat','.',i),range(total)))
        assert len({s.split('root=')[-1] for s in audits})==1
        assert all('certified_height=6 ' in s for s in audits)
        print(total,'independent history audits agree')

if __name__=='__main__':
    os.umask(0o077)
    run(Path(sys.argv[1]).resolve())
