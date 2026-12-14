"""Fresh-client and outage adapters for the isolated twelve-seat fixture."""
from coordination import leader, CHAIN
import ingress
from proposals import client


def select(p,pool,h,bus,target):
    if not p.config.get('joint') or p.config['chain'] != CHAIN.hex() or CHAIN.hex() == (
        '72fcbbe271667665243fcf28c4c4a15f' 'cdd38c7ab7255465b7e9a421a28c817f'):
        raise ValueError('test network only')
    me=p.me
    db=p.home/'db'
    def drop(raw):
        return (int.from_bytes(raw[32:36],'big')==0 and
                (h in (5,13) or (h in (9,17) and me//4!=leader(h,0)//4)))

    result=ingress.select('.',db,p.V,me,h,bytes.fromhex(p.status()['root']),target,
                         lambda view: client(p.config,me,h,db,bus,view),
                         lambda n,k: p.pull(pool,n,k,p.others),p.fetch,
                         lambda: p.catch_up(pool,h,bus),filter_offer=drop)
    return 'replay' if result is None else 'vote'
