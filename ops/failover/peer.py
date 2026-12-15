"""One staging validator. All paths are private to this seat."""
import concurrent.futures, fcntl, hashlib, json, math, os, socket, socketserver, ssl
import struct, subprocess, sys, threading, time
from pathlib import Path

V = './arq-local-validator'
PHASES = ('prevote','precommit','cat5','archive','body','promise','offer','approval','selection','accepted','instant')
LIMIT = 600000

def atomic(path, data):
    tmp = path.with_suffix('.part')
    with tmp.open('wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)
    sync_dir(path.parent)

def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def tls(role, identity_key="peer.key"):
    ctx = ssl.SSLContext(role)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_verify_locations('trust.pem')
    ctx.load_cert_chain('peer.pem',identity_key)
    return ctx

def identity(conn):
    fingerprint = hashlib.sha256(conn.getpeercert(binary_form=True)).hexdigest()
    return config['pins'].index(fingerprint)

def allowed(peer):
    if config.get("continuous"):
        return peer != me
    # Test-only link cut, applied in both directions.
    path = Path('cut')
    return peer != me and not (path.exists() and str(peer) in path.read_text().split())

def location(h, kind, seat):
    if kind=='instant':
        return Path('/var/lib/arq-instant-verified/public.json')
    if kind == 'archive':
        return home/'blocks'/str(h)
    if kind=='approval':
        return Path('rounds')/str(h)/'approval'
    if kind in ('promise','offer','accepted'):
        return Path('rounds')/str(h)/kind
    if kind == 'body':
        return Path('bodies')/str(h)
    return Path('rounds')/str(h)/f'resume-{seat}-{kind}'

def readn(conn, n):
    result = bytearray()
    while len(result) < n:
        part = conn.recv(n-len(result))
        if not part:
            raise EOFError
        result.extend(part)
    return bytes(result)

class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            self.request.settimeout(8)
            self.request.setsockopt(socket.IPPROTO_TCP,socket.TCP_NODELAY,1)
            with server_ctx.wrap_socket(self.request,server_side=True) as conn:
                peer = identity(conn)
                while True:
                    h, code = struct.unpack('!QB',readn(conn,9))
                    if not allowed(peer) or code >= len(PHASES) or str(h) not in schedule:
                        return
                    p = location(h,PHASES[code],me)
                    if PHASES[code]=='archive' and config.get('continuous'):
                        from retention import read
                        try:
                            data=read(p)
                        except FileNotFoundError:
                            data=b''
                    else:
                        data = p.read_bytes() if p.is_file() else b''
                    if config.get('bounded'):
                        from ingress import send_payload
                        send_payload(conn, PHASES[code], data)
                    elif len(data) <= LIMIT:
                        conn.sendall(struct.pack('!I',len(data))+data)
        except (OSError, EOFError, ValueError):
            pass

class Listener(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 64

retry_at = {}

def fetch(peer, h, kind):
    if not allowed(peer):
        return None
    with locks[peer]:
        # Stop opening a fresh socket on every polling pass during an outage.
        # A returning peer can immediately fetch from us on its own connection.
        if retry_at.get(peer,0)>time.monotonic():
            return None
        if config.get('delay_ms'):
            time.sleep(config['delay_ms']/1000)
        try:
            if peer not in links:
                with socket.create_connection(tuple(config['endpoints'][peer]),timeout=.45) as sock:
                    sock.setsockopt(socket.IPPROTO_TCP,socket.TCP_NODELAY,1)
                    conn=client_ctx.wrap_socket(sock)
                if identity(conn) != peer:
                    conn.close()
                    return None
                retry_at.pop(peer,None)
                links[peer]=conn
            conn=links[peer]
            conn.sendall(struct.pack('!QB',h,PHASES.index(kind)))
            if config.get('bounded'):
                from ingress import receive_payload
                return receive_payload(conn, kind, readn)
            n, = struct.unpack('!I',readn(conn,4))
            if n>LIMIT:
                raise ValueError("frame exceeds limit")
            return readn(conn,n) if n else None
        except (OSError, EOFError, ValueError):
            retry_at[peer]=time.monotonic()+.4
            stale=links.pop(peer,None)
            if stale is not None:
                stale.close()
    return None

def command(*args):
    return subprocess.check_output(args,timeout=10,text=True).strip()

def status():
    return dict(pair.split('=',1) for pair in command('./arq-node','status',home/'db').split())

def pull(pool, h, kind, peers):
    jobs = {pool.submit(fetch,i,h,kind):i for i in peers}
    try:
        for future in concurrent.futures.as_completed(jobs):
            raw = future.result()
            if raw:
                yield jobs[future],raw
    finally:
        for j in jobs:
            j.cancel()

def catch_up(pool, h, bus):
    for _, data in pull(pool,h,'archive',others):
        path = bus/'incoming'
        atomic(path,data)
        try:
            if config.get('joint'):
                reply=resident.call('replay',h)
                if reply==['invalid']:
                    continue
                if reply!=['done']:
                    raise RuntimeError('replay failed')
            elif config.get('fresh') and not (bus/'candidate.tx').exists():
                command(V,'replay','.',str(me),path)
            else:
                command(V,'replay-round','.',str(me),path,bus)
        except subprocess.CalledProcessError:
            if int(status()['height']) != h-1:
                raise
            continue
        return True
    return False

def candidate(pool,h,bus):
    path = location(h,'body',me)
    if not path.exists():
        for _,data in pull(pool,h,'body',others):
            if hashlib.sha256(data).hexdigest() == schedule[str(h)]:
                atomic(path,data)
                break
    if not path.exists():
        return False
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != schedule[str(h)]:
        raise RuntimeError('workload mismatch')
    atomic(bus/'candidate.tx',data)
    return True

def next_boundary(origin, now):
    # Restart and replay must never create a new local clock epoch.
    return origin + 5 * (math.floor((now-origin)/5) + 1)

def rejoin_slot(origin, now):
    offset=(now-origin)%5
    return next_boundary(origin,now) if offset>=3 else now

def after_publication(origin,selected):
    # Schedule from the selected slot. A late final signature must not cause
    # only a subset of the seats to skip an additional five seconds.
    return next_boundary(origin,selected)

def slot_epoch(start,origin,height,selected):
    elapsed=math.floor((selected-origin)/5)
    return start+5*max(0,elapsed-(height-4))

def release_time(start, first, h, origin, selected):
    # Keep 600 ms between the common release and the next proposal.
    # A late election still requires all the same signature checks.
    if h < first:
        raise ValueError('height before first slot')
    slot=max(h-first,math.floor((selected-origin)/5))
    return (start+slot*5)*1000+4400


def finalize(pool,h,bus,release_ms):
    mode='vote'
    last_check = time.monotonic()
    previous_phase = None
    while True:
        if config.get('joint'):
            result=resident.call('step',h,release_ms)
        else:
            result = command(V,'drive',str(me),str(h)).split()
        if result[0] == 'done':
            break
        if result[0] != 'need':
            raise RuntimeError('bad driver reply')
        phase = result[1]
        if time.monotonic() - last_check > 1.8:
            last_check = time.monotonic()
            if catch_up(pool,h,bus):
                mode = 'replay'
                break
        # Rust counts distinct verified seats only. Invalid votes never
        # replace the local one. Refresh peer copies on every retry.
        until = time.monotonic()+(.42 if config.get('joint') else 0)
        while True:
            received = 0
            for i,data in pull(pool,h,phase,others):
                path=location(h,phase,i)
                if not path.exists() or path.read_bytes()!=data:
                    atomic(path,data)
                received += 1
                if received >= quorum-1 and previous_phase != phase:
                    break
            if received >= quorum-1 or time.monotonic() >= until:
                break
            time.sleep(.018)
        previous_phase = phase
        if received < quorum-1:
            time.sleep(.025)
    return mode

def run(pool):
    tip = status()
    if tip['chain'] != config['chain']:
        raise RuntimeError('wrong ledger')
    origin = config['start'] - time.time() + time.monotonic()
    next_slot = origin
    h = int(tip['height']) + 1
    while h <= config['last']:
        bus = Path('rounds')/str(h)
        if not config.get("joint"):
            bus.mkdir(exist_ok=True)
            sync_dir(bus.parent)
        target = max(next_slot, origin+(h-config.get('first',4))*5)
        time.sleep(max(0,target-time.monotonic()))
        begin = time.monotonic()
        mode='vote'
        if config.get('fresh'):
            import proposals
            select = proposals.select
            if config.get('joint'):
                from joint_peer import select
            round_origin=origin+(h-config['first'])*5 if config.get('joint') else target
            mode=select(sys.modules[__name__],pool,h,bus,round_origin)
            if mode=='vote':
                # A long outage can leave the height clock behind the slot
                # clock. Rejoin the current global slot after selection while
                # preserving the origin and the validator's durable journal.
                selected_time=time.monotonic()
                # If a prolonged outage ended too late to finish the current
                # slot, move publication and the next start together.
                if config.get('joint') and selected_time-round_origin >= 5:
                    selected_time=rejoin_slot(origin,selected_time)
                publication_epoch=slot_epoch(config['start'],origin,h,selected_time)
                os.environ['ARQ_TRIAL_SLOT_START']=str(publication_epoch)
        else:
            while not candidate(pool,h,bus):
                time.sleep(.1)
            if begin-target > .3 and catch_up(pool,h,bus):
                mode = 'replay'
        if mode=='vote':
            # After catching up, a height can be many time slots behind its
            # original target. Join an active vote or wait for the next common
            # boundary. A peer hint can affect timing only, never authorization.
            if not config.get('fresh') and begin-target > .3 and (begin-origin) % 5 > .3:
                ongoing = any(pull(pool,h,'prevote',others))
                if not ongoing:
                    time.sleep(max(0,next_boundary(origin,begin)-time.monotonic()))
                begin = time.monotonic()
            release_ms = (release_time(config['start'],config['first'],h,origin,selected_time)
                          if config.get('joint') else 0)
            mode=finalize(pool,h,bus,release_ms)
        end = time.monotonic()
        state = status()
        if int(state['height']) != h:
            raise RuntimeError('commit height mismatch')
        archive = location(h,'archive',me).read_bytes()
        if archive[:19] != b'ARQ_LOCAL_COMMIT_V2':
            raise RuntimeError('missing strong certificate')
        n = 39+int.from_bytes(archive[35:39],'little')
        pre = archive[n]
        cat = archive[n+1+3312*pre]
        if min(pre,cat)<quorum or max(pre,cat)>count:
            raise RuntimeError('missing quorum')
        entry = dict(h=h,seat=me,mode=mode,begin=begin,end=end,wall=time.time(),
                     root=state['root'],pre=pre,cat=cat,bytes=len(archive),work=end-begin)
        if config.get('joint'):
            local = (home/'receipts'/str(h)).read_bytes()
            receipt = dict(field.split('=',1) for field in local.decode('ascii').split())
            if (receipt['chain'] != state['chain'] or receipt['root'] != state['root']
                    or receipt['height'] != str(h) or receipt['success'] != 'true'
                    or receipt['tx'] != hashlib.sha3_256(archive[39:n]).hexdigest()):
                raise RuntimeError('wrong local certified receipt')
            entry['receiptHash'] = hashlib.sha256(local).hexdigest()
        if config.get('fresh'):
            raw=archive[39:n]
            burn=config.get('instant') and h in proposals.BURNS
            if burn and config.get('approvals'):
                expiry=config['start']+(h-4)*5+240
                response=command(V,'attest',str(me),str(expiry))
                assert len(response.split())==3
                atomic(bus/'approval',response.encode('ascii'))
                entry['approval']=[me,h,expiry,time.time(),response]
                missing=(h-7)//4
                if me//4!=missing:
                    deadline=time.monotonic()+1.5
                    found={me}
                    while len(found)<8 and time.monotonic()<deadline:
                        for i,data in pull(pool,h,'approval',[j for j in others if j//4!=missing and j not in found]):
                            if data and 175<len(data)<320:
                                atomic(bus/f'approval-{i}',data)
                                found.add(i)
                        if len(found)<8:
                            time.sleep(.02)
                    assert len(found)==8
                    entry['collected']=time.time()
            if burn:
                assert len(raw)==3481 and raw[114]==10 and raw[135:155]==bytes([85])*20
                assert raw[115:135].hex()=='e78a0f7e598cc8b0bb87894b0f60dd2a88d6a8ab'
            else:
                assert len(raw)==3473 and raw[114]==1 and raw[115:147].hex()==config['receiver']
            entry.update(view=int((bus/'selected').read_text()) if (bus/'selected').exists() else -1,
                         payment=hashlib.sha3_256(raw).hexdigest(),
                         sender=config['signers'].index(raw[34:66].hex()),
                         amount=int.from_bytes(raw[155:171] if burn else raw[147:163],'little'))
        print(json.dumps(entry),flush=True)
        if mode=='vote':
            next_slot = (after_publication(origin,selected_time) if config.get('joint')
                         else next_boundary(origin,end))
        h+=1

if __name__ == '__main__':
    os.umask(0o077)
    lock = open('seat.lock','a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    config = json.loads(Path('config.json').read_text())
    me = config['seat']
    count=len(config['pins'])
    if count not in (4,12,13) or len(set(config['pins']))!=count or len(config['endpoints'])!=count:
        raise ValueError("invalid roster")
    quorum=config.get('voting_threshold',2*count//3+1)
    if (count,quorum) not in ((4,3),(12,8),(12,9),(13,9)):
        raise ValueError("invalid trial threshold")
    others = [i for i in range(count) if i != me]
    links={}
    locks={i:threading.Lock() for i in others}
    schedule = config['schedule']
    if config.get('fresh'):
        assert __debug__ and not schedule and count==12 and quorum==8 and config['first']==4
        os.environ['ARQ_TRIAL_SLOT_START']=str(config['start'])
        schedule={str(i):None for i in range(4,config['last']+1)}
    home = Path(f'val-{me}')
    os.environ['CREDENTIALS_DIRECTORY'] = os.getcwd()
    if config.get('joint'):
        from seat_service import Seat
        resident=Seat(V,'.',me)
    client_ctx,server_ctx = tls(ssl.PROTOCOL_TLS_CLIENT),tls(ssl.PROTOCOL_TLS_SERVER)
    with Listener(tuple(config['endpoints'][me]),Handler) as listener:
        threading.Thread(target=listener.serve_forever,daemon=True).start()
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(6,count-1)) as pool:
            run(pool)
        # Stay available for slower peers until the harness stops the seat.
        threading.Event().wait()
