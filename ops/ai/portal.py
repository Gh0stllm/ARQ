"""Bounded first-in-first-out staging relay. Only nginx can reach this Unix socket."""
import collections,json,os,queue,re,shutil,socketserver,subprocess,threading,time
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from ai_budget import quote

SOCKET=Path('/run/arq-ai-stage/api.sock')
ORIGIN='https://gpt2.arq.fyi'
LIMIT=10
cv=threading.Condition()
history=collections.OrderedDict()
pending=collections.deque()
responses=queue.Queue()
worker=subprocess.Popen(['/usr/bin/python3','-B','-u','run.py','console'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
profile=json.loads(worker.stdout.readline())
assert profile['event']=='ready' and profile['chunk']==100
del profile['event']

def read():
    try:
        for line in worker.stdout:responses.put(json.loads(line))
    finally:responses.put(None)

def process():
    while True:
        with cv:
            cv.wait_for(lambda:pending)
            job=pending[0]
        payload=json.dumps(job['req']).encode()+b'\n'
        worker.stdin.write(payload)
        worker.stdin.flush()
        while True:
            msg=responses.get(timeout=38)
            if msg is None:raise RuntimeError('worker exited')
            with cv:
                if msg['event']=='slot':
                    profile['height']=msg['height']
                job['events'].append(msg)
                job['done']=msg['event'] in ('complete','declined')
                if job['done']:pending.popleft()
                cv.notify_all()
                if job['done']:break

def guard():
    try:process()
    finally:os._exit(1)

class Portal(BaseHTTPRequestHandler):
    def address_string(self):return 'nginx'
    def log_message(self,*args):pass
    def send(self,status,obj):
        b=json.dumps(obj).encode()+b'\n'
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(b)))
        self.end_headers()
        self.wfile.write(b)
    def do_GET(self):
        if self.path!='/profile':return self.send(404,{})
        with cv:
            body=dict(profile,busy=bool(pending),occupied=len(pending),capacity=LIMIT,online=worker.poll() is None)
        self.send(200,body)
    def do_POST(self):
        if self.headers.get('Origin')!=ORIGIN or self.path not in ('/run','/resume') or self.headers.get('Content-Type')!='application/json':
            return self.send(403,{})
        try:
            self.connection.settimeout(10)
            n=int(self.headers.get('Content-Length','0'))
            if not 1<=n<=1024:raise ValueError()
            args=json.loads(self.rfile.read(n))
            key=args['request']
            if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):raise ValueError()
            if self.path=='/run':
                count=args['count']
                if type(count)!=int or count not in (20,40,41,60,100,120,200):raise ValueError()
                quote(args['prompt'],count,fast=True)
                req=dict(request=key,prompt=args['prompt'],count=count)
        except (KeyError,TypeError,ValueError,RecursionError):
            return self.send(400,{})
        with cv:
            job=history.get(key)
            if self.path=='/resume':
                if job is None:return self.send(404,{})
            elif job is not None:
                if job['req']!=req:return self.send(409,{})
            else:
                if len(pending)>=LIMIT:return self.send(429,dict(capacity=LIMIT))
                if worker.poll() is not None or shutil.disk_usage('.').free<100*1024**3:
                    return self.send(503,{})
                job=dict(req=req,events=[],done=False)
                history[key]=job
                if len(history)>128:history.popitem(last=False)
                pending.append(job)
                cv.notify_all()
        self.send_response(200)
        self.send_header('Content-Type','application/x-ndjson')
        self.send_header('X-Accel-Buffering','no')
        self.end_headers()
        cursor=0
        last=None
        while True:
            with cv:
                position=0 if job['done'] else pending.index(job)
                part=job['events'][cursor:]
                cursor+=len(part)
                done=job['done']
                if not done and position!=last and not part:
                    part=[dict(event='queue',ahead=position)]
                last=position
                if not part and not done:
                    cv.wait(timeout=5)
                    continue
            for event in part:
                self.wfile.write(json.dumps(event).encode()+b'\n')
                self.wfile.flush()
            if done:return

class Server(socketserver.ThreadingMixIn,socketserver.UnixStreamServer):
    daemon_threads=True
    request_queue_size=32
    def handle_error(self,request,client_address):
        # A closed browser never cancels or repeats a signed request.
        pass

threading.Thread(target=read,daemon=True).start()
threading.Thread(target=guard,daemon=True).start()
SOCKET.unlink(missing_ok=True)
with Server(str(SOCKET),Portal) as server:
    os.chmod(SOCKET,0o660)
    server.serve_forever()
