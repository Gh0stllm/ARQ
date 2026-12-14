"""Fresh-client and outage adapters for the isolated twelve-seat fixture."""
from coordination import Round, leader, CHAIN
from agreement import agreement
from proposals import client


def select(p,pool,h,bus,target):
    if not p.config.get('joint') or p.config['chain'] != CHAIN.hex() or CHAIN.hex() == (
        '72fcbbe271667665243fcf28c4c4a15f' 'cdd38c7ab7255465b7e9a421a28c817f'):
        raise ValueError('test network only')
    me=p.me
    db=p.home/'db'
    state=Round(bus/'proposal.db',me,h,bytes.fromhex(p.status()['root']),p.V,'.',db)
    if not state.path.exists():
        if any((bus/x).exists() for x in ('promise','offer','candidate.tx','accepted')):
            raise RuntimeError('lost journal')
        state.create()
    def publish(kind,wire):
        dest=bus/kind
        if not dest.exists() or dest.read_bytes()!=wire:
            p.atomic(dest,wire)

    def fetch(i,kind):
        raw=(bus/kind).read_bytes() if i==me and (bus/kind).exists() else (
            None if i==me else p.fetch(i,h,kind))
        if kind=='offer' and raw and int.from_bytes(raw[32:36],'big')==0:
            if h in (5,13) or (h in (9,17) and me//4 != leader(h,0)//4):
                return None
        return raw

    result=agreement(state,target,lambda view: client(p.config,me,h,db,bus,view),
                     publish,lambda kind: p.pull(pool,h,kind,p.others),fetch,
                     lambda: p.catch_up(pool,h,bus))
    if result is None:
        return 'replay'
    view,body=result
    saved=bus/'candidate.tx'
    if saved.exists() and saved.read_bytes()!=body:
        raise RuntimeError('conflicting durable proposal')
    publish('candidate.tx',body)
    publish('selected',str(view).encode())
    return 'vote'
