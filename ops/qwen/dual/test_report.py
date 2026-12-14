"""Check each negative case against captured records. No wallets or network."""
from copy import deepcopy
from pathlib import Path
import sys
from report import read,check

def exercise(folder,i):
    rows=read(folder,i)
    report=check(rows,i)
    assert len(report['blocks'])==18 and len(report['runs'])==3
    for index,key,value in [(0,'sha','00'*32),(1,'model','00'*32),(2,'height',89),
                            (4,'votes',3),(4,'payments',2),(5,'cursor',0),
                            (5,'tx',rows[4]['tx']),(6,'tokens',[1]*19),
                            (6,'height',92),(-4,'paid',53),(-3,'bytes',0),
                            (-2,'roots',['00'*32]*4),(-1,'root','00'*32)]:
        altered=deepcopy(rows)
        altered[index][key]=value
        try:check(altered,i)
        except (AssertionError,ValueError):continue
        raise RuntimeError(f'accepted a change to {key} in record {index}')
    print(report['model'],'verified, rejected 13 inconsistent records')

def check_overlap(folder,i):
    direct=check(read(folder,i),i)
    rows=read(folder,i,'ahead')
    result=check(rows,i,direct)
    assert result['prediction_matches']==60
    for change in ('cold','answer','parent','decode','seat','timing','hit','replay'):
        r=deepcopy(rows)
        if change=='cold':r[-3]['model']='f'*64
        if change=='answer':r[-8]['answer']='changed'
        if change=='parent':r[0]['root']='0'*64
        if change=='decode':r[3]['tokens'][0]^=1
        if change=='seat':r[-5]['seats'].pop()
        if change=='timing':r[-5]['seats'][0][1][2]=float('nan')
        if change=='hit':r[-5]['seats'][1][1][1]=False
        if change=='replay':r[-2]['roots'][0]='00'*32
        try:check(r,i,direct)
        except (AssertionError,ValueError):continue
        raise RuntimeError(f'accepted change to {change}')
    print(result['model'],'verified, rejected 8 inconsistent overlap records')
    return result

def check_priority(folder,i,overlap):
    rows=read(folder,i,'priority')
    result=check(rows,i,overlap)
    assert result['prediction_matches']==60
    for index,k,v in [(0,'head_start',0),(0,'root',overlap['parent_root']),
                       (3,'tokens',[0]*20),(-1,'height',126)]:
        changed=deepcopy(rows)
        changed[index][k]=v
        try:check(changed,i,overlap)
        except (ValueError,AssertionError):continue
        raise RuntimeError(f'accepted alteration of {k}')
    print(result['model'],'verified, rejected 4 inconsistent priority records')


if __name__=='__main__':
    for i in (2,3):
        exercise(Path(sys.argv[1]),i)
        if '--direct-only' not in sys.argv:
            a=check_overlap(Path(sys.argv[1]),i)
            if '--through-overlap' not in sys.argv:check_priority(Path(sys.argv[1]),i,a)
