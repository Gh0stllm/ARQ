"""Loopback-only transport to an isolated, transient Contabo trial. Never accepts arbitrary transactions."""
import sys,subprocess,json,threading,hashlib,mimetypes,os,queue,time,re
from collections import OrderedDict
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer

from ai_budget import quote
base=Path(__file__).resolve().parents[1]/'sites'
allowed={'/favicon.ico':'../assets/arq-icon.png','/':'ai-trial/index.html','/app.js':'ai-trial/app.js','/style.css':'explorer/style.css',
         '/ai/studio.css':'explorer/ai/studio.css','/field.js':'explorer/ai/field.js',
         '/assets/ibm-plex-mono.woff2':'explorer/assets/ibm-plex-mono.woff2',
         '/tokenizer.js':'explorer/ai/tokenizer.js','/tokenizer.json':'explorer/ai/tokenizer.json'}
for asset in ('studio.js','chat.css','public.css','activity.js','activity.css','ghost.js',
              'assets/arq-icon.png','assets/editorial.woff2','assets/space-grotesk.ttf'):
    allowed['/'+asset]='qwen/'+asset
allowed['/app.js?v=3']='ai-trial/app.js'
pkg=Path(sys.argv[1])
assert __debug__ and len(sys.argv)>=3
if hashlib.sha256((base/allowed['/tokenizer.json']).read_bytes()).hexdigest()!='8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6':
    raise ValueError('Missing pinned tokenizer')
# Only one command at a time may use the SSH channel. Browser connections
# subscribe to events separately, so closing a tab cannot hold the worker.
transport=threading.Lock()
changed=threading.Condition()
replies=queue.Queue()
history=OrderedDict()
lifetime=3600
offline=threading.Event()

def read_events():
    try:
        for line in worker.stdout:
            replies.put(json.loads(line))
    finally:
        replies.put(None)
        offline.set()

def stop_transport():
    offline.set()
    if worker.poll() is None:
        worker.terminate()

def send(req):
    worker.stdin.write(json.dumps(req).encode()+b'\n')
    worker.stdin.flush()

def reply(timeout):
    event=replies.get(timeout=timeout)
    if event is None:raise ConnectionError('trial ended')
    return event

def ping():
    global last_pong
    send({'ping':True})
    if reply(8).get('event')!='pong':raise ConnectionError('out of sync')
    last_pong=time.monotonic()

def keepalive():
    while not offline.wait(15):
        if not transport.acquire(False):continue
        try:
            ping()
        except (OSError,queue.Empty):
            stop_transport()
        finally:transport.release()

def publish(job,event):
    with changed:
        job['events'].append(json.dumps(event).encode()+b'\n')
        job['done']=event['event'] in ('complete','declined','lost')
        changed.notify_all()

def execute(job):
    sent=False
    try:
        ping()
        sent=True
        send(job['request'])
        while not job['done']:
            publish(job,reply(30))
    except (OSError,queue.Empty):
        publish(job,{'event':'lost','submitted':sent})
        stop_transport()
    finally:
        transport.release()

def remaining():
    return max(0,int(deadline-time.monotonic()))

class Handler(BaseHTTPRequestHandler):
    def ok(self,mime):
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
    def do_GET(self):
        if self.headers.get('Host')==host and self.path=='/profile':
            self.ok('application/json')
            self.wfile.write(json.dumps(dict(chunk=ready['chunk'],chain=ready['chain'],remaining=remaining(),last_response_s=int(time.monotonic()-last_pong),busy=any(not j['done'] for j in list(history.values())),online=not offline.is_set())).encode())
            return
        if self.headers.get('Host')!=host or self.path not in allowed:
            self.send_error(404);return
        f=base/allowed[self.path]
        self.ok(mimetypes.guess_type(f)[0] or 'application/octet-stream')
        self.wfile.write(f.read_bytes())
    def do_POST(self):
        if (self.headers.get('Host')!=host or self.headers.get('Origin')!='http://'+host or
            self.path not in ('/run','/resume') or self.headers.get('Content-Type')!='application/json'):
            self.send_error(403);return
        try:
            size=int(self.headers.get('Content-Length',0))
            if not 1<=size<=1024:raise ValueError()
            data=json.loads(self.rfile.read(size))
            identifier=data['request']
            if not isinstance(identifier,str) or not re.fullmatch('[0-9a-f]{32}',identifier):raise ValueError()
            if self.path=='/run':
                quote(data['prompt'],data['count'],fast=ready['chunk']==100)
                req=dict(prompt=data['prompt'],count=data['count'],request=identifier)
        except (ValueError,TypeError,KeyError):
            self.send_error(400);return
        with changed:
            job=history.get(identifier)
            if self.path=='/resume':
                if job is None:self.send_error(404);return
            elif job is not None:
                if job['request']!=req:self.send_error(409);return
            else:
                if offline.is_set() or remaining()<45:self.send_error(503);return
                if not transport.acquire(timeout=1):self.send_error(409);return
                job=dict(request=req,events=[],done=False)
                history[identifier]=job
                if len(history)>32:history.popitem(last=False)
                threading.Thread(target=execute,args=(job,),daemon=True).start()
        self.connection.settimeout(12)
        self.ok('application/x-ndjson')
        index=0
        try:
            while True:
                with changed:
                    changed.wait_for(lambda:len(job['events'])>index or job['done'])
                    if len(job['events'])==index:return
                    line=job['events'][index]
                    index+=1
                self.wfile.write(line)
                self.wfile.flush()
        except OSError:pass

with ThreadingHTTPServer(('127.0.0.1',int(os.environ.get('ARQ_PREVIEW_PORT','0'))),Handler) as server:
    host='127.0.0.1:'+str(server.server_port)
    cmd=("systemd-run --quiet --pipe --collect --wait -p DynamicUser=yes -p PrivateNetwork=yes "
         "-p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes "
         f"-p CPUQuota=700% -p CPUWeight=20 -p MemoryMax=3G -p TasksMax=64 -p RuntimeMaxSec={lifetime} "
         "-p Nice=10 -p IOWeight=20 -p InaccessiblePaths=/var/lib/arq-chain "
         f"/bin/sh -ec 'cd /tmp; umask 077; head -c {pkg.stat().st_size} > fixture.tgz; tar -xzf fixture.tgz; exec python3 -u run.py console'")
    with subprocess.Popen([*sys.argv[2:],cmd],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as worker:
        worker.stdin.write(pkg.read_bytes());worker.stdin.flush()
        ready=json.loads(worker.stdout.readline())
        if ready['event']!='ready':raise RuntimeError('Trial service did not start')
        last_pong=time.monotonic()
        deadline=last_pong+lifetime-5
        threading.Thread(target=read_events,daemon=True).start()
        threading.Thread(target=keepalive,daemon=True).start()
        print('http://'+host+'/',flush=True)
        print(json.dumps(ready),flush=True)
        server.timeout=1
        try:
            while worker.poll() is None and remaining()>0:server.handle_request()
        finally:stop_transport()
