"""Loopback-only transport to an isolated, transient Contabo trial. Never accepts arbitrary transactions."""
import sys,subprocess,json,threading,hashlib,mimetypes
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer

from ai_budget import quote
base=Path(__file__).resolve().parents[1]/'sites'
allowed={'/favicon.ico':'../assets/arq-icon.png','/':'ai-trial/index.html','/app.js':'ai-trial/app.js','/style.css':'explorer/style.css',
         '/ai/studio.css':'explorer/ai/studio.css','/field.js':'explorer/ai/field.js',
         '/assets/ibm-plex-mono.woff2':'explorer/assets/ibm-plex-mono.woff2',
         '/tokenizer.js':'explorer/ai/tokenizer.js','/tokenizer.json':'explorer/ai/tokenizer.json'}
pkg=Path(sys.argv[1])
assert __debug__ and len(sys.argv)>=3
if hashlib.sha256((base/allowed['/tokenizer.json']).read_bytes()).hexdigest()!='8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6':
    raise ValueError('Missing pinned tokenizer')
lock=threading.Lock()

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
            self.wfile.write(json.dumps(dict(chunk=ready['chunk'],chain=ready['chain'])).encode())
            return
        if self.headers.get('Host')!=host or self.path not in allowed:
            self.send_error(404);return
        f=base/allowed[self.path]
        self.ok(mimetypes.guess_type(f)[0] or 'application/octet-stream')
        self.wfile.write(f.read_bytes())
    def do_POST(self):
        if (self.headers.get('Host')!=host or self.headers.get('Origin')!='http://'+host or
            self.path!='/run' or self.headers.get('Content-Type')!='application/json'):
            self.send_error(403);return
        try:
            size=int(self.headers.get('Content-Length',0))
            if not 1<=size<=1024:raise ValueError()
            data=json.loads(self.rfile.read(size))
            quote(data['prompt'],data['count'],fast=ready['chunk']==100)
            identifier=data['request']
            if type(identifier)!=str or len(identifier)!=32 or len(bytes.fromhex(identifier))!=16:raise ValueError()
            req=dict(prompt=data['prompt'],count=data['count'],request=identifier)
        except (ValueError,TypeError,KeyError):
            self.send_error(400);return
        if not lock.acquire(False):
            self.send_error(409);return
        try:
            if worker.poll() is not None:self.send_error(503);return
            worker.stdin.write(json.dumps(req).encode()+b'\n')
            worker.stdin.flush()
            self.ok('application/x-ndjson')
            connected=True
            while True:
                raw=worker.stdout.readline()
                if not raw:break
                event=json.loads(raw)
                if connected:
                    try:self.wfile.write(raw);self.wfile.flush()
                    except OSError:connected=False
                if event['event'] in ['complete','declined']:break
        finally:lock.release()

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    host='127.0.0.1:'+str(server.server_port)
    cmd=("systemd-run --quiet --pipe --collect --wait -p DynamicUser=yes -p PrivateNetwork=yes "
         "-p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes "
         "-p CPUQuota=700% -p CPUWeight=20 -p MemoryMax=3G -p TasksMax=64 -p RuntimeMaxSec=1200 "
         "-p Nice=10 -p IOWeight=20 -p InaccessiblePaths=/var/lib/arq-chain "
         f"/bin/sh -ec 'cd /tmp; umask 077; head -c {pkg.stat().st_size} > fixture.tgz; tar -xzf fixture.tgz; exec python3 -u run.py console'")
    with subprocess.Popen([*sys.argv[2:],cmd],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as worker:
        worker.stdin.write(pkg.read_bytes());worker.stdin.flush()
        ready=json.loads(worker.stdout.readline())
        if ready['event']!='ready':raise RuntimeError('Trial service did not start')
        print('http://'+host+'/',flush=True)
        print(json.dumps(ready),flush=True)
        server.timeout=1
        while worker.poll() is None:server.handle_request()
