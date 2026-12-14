"""Bounded streaming relay. Only the public ARQ web proxy can reach this listener."""
import sqlite3, socket, re, http.client, json, os, ssl, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path('/opt/arq-studio')
PORT=18465
LIMIT=384
SLOTS=threading.BoundedSemaphore(2)
EXTRA=threading.BoundedSemaphore(1)
GLM=threading.BoundedSemaphore(1)
FLAVORS={'gemma':'glm','phi':'glm-open'}
EXTRAS={'gemma':'huihui','phi':'dolphin'}
DISTILLS={'gemma':{'opus-distill':18469,'kimi-distill':18470},'phi':{'gpt-distill':18469}}
LABELS={'opus-distill':'Qwen3.5 4B Heretic trained on Claude Opus 4.6 examples',
        'kimi-distill':'Qwen3 4B trained on Kimi 2.5 examples',
        'gpt-distill':'Qwen3 4B trained on GPT-5.2 High examples'}
DISTILL_SLOTS={name:threading.BoundedSemaphore(1) for name in LABELS}
LOCK=threading.Lock()
QUEUE=None

def open_queue(path):
    con=sqlite3.connect(path, check_same_thread=False, timeout=2)
    con.execute("PRAGMA synchronous=FULL")
    con.execute("CREATE TABLE IF NOT EXISTS pending(id TEXT UNIQUE,model TEXT,phase TEXT,value TEXT)")
    return con

def queue():
    global QUEUE
    if QUEUE is None:
        QUEUE=open_queue(':memory:')
    return QUEUE

def activity(model,text=None):
    import ai_activity
    event,client=ai_activity.make(model,text)
    with LOCK,queue() as db:
        if db.execute("SELECT count(*) FROM pending").fetchone()[0]>=4096:
            raise RuntimeError('receipt queue full')
        db.execute("INSERT INTO pending VALUES(?,?,?,?)",
                   (client['id'],event['model'],event['phase'],event['value']))
    return client

def poll(ack):
    if not isinstance(ack,list) or len(ack)>32 or any(
            not isinstance(k,str) or not re.fullmatch('[a-f0-9]{64}',k) for k in ack):
        raise ValueError
    with LOCK,queue() as db:
        db.executemany("DELETE FROM pending WHERE id=?",[(k,) for k in ack])
        return [dict(model=m,phase=p,value=v) for m,p,v in
                db.execute("SELECT model,phase,value FROM pending ORDER BY rowid LIMIT 32")]

def visible_answer(content):
    # Some quantizations emit an extra reasoning boundary even when the
    # backend has already extracted reasoning into a different field.
    value=content.rsplit('</think>',1)[-1].strip()
    if not value or '<think' in value or '<|' in value or '</think' in value:
        raise RuntimeError('incomplete final answer')
    return value

def validate(payload):
    turns=payload.get('turns') if isinstance(payload,dict) else None
    if not isinstance(turns,list) or not 1<=len(turns)<=9 or len(turns)%2!=1:
        raise ValueError
    if any(type(s)!=str or not s.strip() or len(s.encode())>(4096 if i%2==0 else 8192)
           or '\x00' in s for i,s in enumerate(turns)):
        raise ValueError
    return turns

def tokenize(text,special=False):
    c=http.client.HTTPConnection('127.0.0.1',PORT,timeout=8)
    try:
        data=json.dumps(dict(content=text,parse_special=special,add_special=False))
        c.request('POST','/tokenize',data,{'Content-Type':'application/json'})
        r=c.getresponse()
        if r.status!=200: raise RuntimeError
        return json.loads(r.read(131072))['tokens']
    finally: c.close()

def prompt(model,turns,encode=tokenize):
    gemma=model=='gemma'
    begin=encode('<bos>',True) if gemma else []
    user=encode('<start_of_turn>user\n' if gemma else '<|user|>',True)
    answer=encode('<start_of_turn>model\n' if gemma else '<|assistant|>',True)
    end=encode('<end_of_turn>\n' if gemma else '<|end|>',True)
    parts=[]
    for i in range(len(turns)-1,-1,-1):
        parts.insert(0,(answer if i%2 else user)+encode(turns[i])+end)
        if i%2==0:
            candidate=begin+sum(parts,[])+answer
            if len(candidate)>2440:
                if i==len(turns)-1: raise ValueError
                break
            result=candidate
    return result

def available(port=PORT):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=2)
    try:
        c.request('GET','/health')
        return c.getresponse().status==200
    except OSError: return False
    finally: c.close()

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,code,obj):
        self.send_response(code)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(json.dumps(obj).encode())

    def ledger(self,request):
        try:
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(5)
                client.connect('/run/arq-staging/ledger.sock')
                client.sendall(json.dumps(request,ensure_ascii=False).encode()+b'\n')
                with client.makefile('rb') as stream:
                    code=int(stream.readline(5))
                    data=stream.read(210000)
            if not 0<len(data)<210000 or code not in (200,202,400,404,409,429,503):raise ValueError
        except (ValueError,OSError):return self.reply(503,{})
        self.send_response(code)
        binary=code==200 and request['op']=='certificate'
        self.send_header('Content-Type','application/octet-stream' if binary else 'application/json')
        if binary:self.send_header('Content-Disposition','attachment; filename="block-%s.bin"'%request['height'])
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        for model,port in DISTILLS[self.server.model].items():
            if self.path=='/'+model+'/status':
                return self.reply(200 if available(port) else 503,dict(model=model,limit=LIMIT))
        if self.path=='/glm/status':
            return self.reply(200 if available(18468) else 503,dict(model=FLAVORS[self.server.model],limit=LIMIT))
        if self.path=='/extra/status':
            return self.reply(200 if available(18467) else 503,dict(model=EXTRAS[self.server.model],limit=LIMIT))
        if self.path=='/public/status':return self.ledger(dict(op='status'))
        if m:=re.fullmatch('/public/run/([0-9a-f]{32})',self.path):
            return self.ledger(dict(op='read',id=m[1]))
        if m:=re.fullmatch('/public/certificate/([0-9]{1,7})',self.path):
            return self.ledger(dict(op='certificate',height=int(m[1])))
        if self.path!='/status': return self.reply(404,{})
        self.reply(200 if available() else 503,dict(model=self.server.model,limit=LIMIT))

    def private_answer(self,text):
        ids=prompt(self.server.model,validate(dict(turns=[text])))
        req=dict(prompt=ids,n_predict=256,temperature=0.55,top_p=0.91,top_k=40,
                 repeat_penalty=1.08,cache_prompt=False,stream=False,
                 stop=['<end_of_turn>','<start_of_turn>','<|end|>','<|user|>','<|assistant|>'])
        c=http.client.HTTPConnection('127.0.0.1',PORT,timeout=100)
        try:
            c.request('POST','/completion',json.dumps(req),{'Content-Type':'application/json'})
            r=c.getresponse()
            if r.status!=200: raise RuntimeError
            return json.loads(r.read(131072))['content']
        finally:
            c.close()

    def do_POST(self):
        if self.path=='/internal/events':
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=4096:raise ValueError
                return self.reply(200,poll(json.loads(self.rfile.read(size))))
            except (ValueError,TypeError,RecursionError):
                return self.reply(400,{})
        if self.path=='/internal/qwen-opening':
            # This path has no public nginx location. Server.verify_request
            # admits only the ARQ gateway, over the pinned TLS listener.
            try:
                size=int(self.headers.get('Content-Length','0'))
                if (not 5<=size<=321 or self.headers.get_content_type()!='application/octet-stream'
                        or size%4!=1):
                    raise ValueError
                data=self.rfile.read(size)
                if len(data)!=size:raise ValueError
                with socket.socket(socket.AF_UNIX) as c:
                    c.settimeout(12)
                    c.connect('/run/arq-qwen-in/open.sock')
                    c.sendall(data)
                    c.shutdown(socket.SHUT_WR)
                    with c.makefile('rb') as stream:
                        if data[0]>32:
                            self.send_response(200)
                            self.send_header('Content-Type','application/octet-stream')
                            self.send_header('Connection','close')
                            self.end_headers()
                            try:
                                for _ in range(4):
                                    record=stream.read(33)
                                    if len(record)!=33:return
                                    self.wfile.write(record)
                                    self.wfile.flush()
                            except OSError:pass
                            return
                        result=stream.read(33)
                if len(result)!=32:raise ValueError
                return self.reply(200,dict(digest=result.hex()))
            except (ValueError,OSError):
                return self.reply(503,{})
        if self.path=='/public/submit':
            return self.reply(410,{})
        if self.path in ('/api/sealed-key','/api/sealed'):
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=16384 or self.headers.get_content_type()!='application/json':
                    raise ValueError
                body=json.loads(self.rfile.read(size))
            except (ValueError,TypeError,RecursionError):
                return self.reply(400,{})
            return self.reply(*sealed_chat.handle(self.path,body,self.server.model,SLOTS,self.private_answer))
        ports=DISTILLS[self.server.model]
        distill=next((key for key in ports if self.path=='/'+key+'/chat'),None)
        if not distill and self.path not in ('/chat','/extra/chat','/glm/chat'):return self.reply(404,{})
        glm=self.path=='/glm/chat'
        extra=self.path!='/chat'
        model=distill if distill else FLAVORS[self.server.model] if glm else EXTRAS[self.server.model] if extra else self.server.model
        slots=DISTILL_SLOTS[distill] if distill else GLM if glm else EXTRA if extra else SLOTS
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=32768 or self.headers.get_content_type()!='application/json':raise ValueError
            turns=validate(json.loads(self.rfile.read(size).decode()))
        except (ValueError,TypeError,RecursionError):
            return self.reply(400,dict(error='Check your message and try again.'))
        if not slots.acquire(blocking=False): return self.reply(429,dict(error='Model busy'))
        # Six concurrent requests can each need a prompt and a reply row.
        try:
            with LOCK:
                if queue().execute("SELECT count(*) FROM pending").fetchone()[0]>4084:
                    slots.release()
                    return self.reply(503,{})
        except sqlite3.Error:
            slots.release()
            return self.reply(503,{})
        port=ports[distill] if distill else 18468 if glm else 18467 if extra else PORT
        c=http.client.HTTPConnection('127.0.0.1',port,timeout=75 if glm or distill else 45)
        started=False
        try:
            if extra:
                messages=[dict(role='assistant' if i%2 else 'user',content=t) for i,t in enumerate(turns)]
                req=dict(messages=messages,max_tokens=LIMIT,temperature=.55,top_p=.91,stream=True,
                         stream_options=dict(include_usage=True))
                if distill:
                    messages.insert(0,dict(role='system',content=(
                        'You are '+LABELS[distill]+'. You run on the ARQ execution layer. '
                        'Identify yourself as a community Qwen derivative if asked about your identity. '
                        'Regular chats publish activity commitments. The message text stays on the execution layer. '
                        'Give a direct, concise answer.')))
                    req.update(temperature=.6)
                if glm:
                    req.update(chat_template_kwargs=dict(enable_thinking=False),temperature=.7)
                url='/v1/chat/completions'
            else:
                ids=prompt(model,turns)
                req=dict(prompt=ids,n_predict=LIMIT,temperature=0.55,top_p=0.91,top_k=40,
                         repeat_penalty=1.08,cache_prompt=False,stream=True,
                         stop=['<end_of_turn>','<start_of_turn>','<|end|>','<|user|>','<|assistant|>'])
                url='/completion'
            c.request('POST',url,json.dumps(req),{'Content-Type':'application/json'})
            r=c.getresponse()
            if r.status==400:raise ValueError
            if r.status!=200:raise RuntimeError
            begin=activity(model)
            self.send_response(200)
            self.send_header('Content-Type','application/x-ndjson')
            self.send_header('X-Accel-Buffering','no')
            self.end_headers()
            started=True
            self.wfile.write(json.dumps({'text':'','begin':begin}).encode()+b'\n')
            answer=[]
            deadline=time.monotonic()+(215 if glm or distill else 150)
            while time.monotonic()<deadline:
                line=r.readline(65536)
                if not line:break
                if not line.startswith(b'data: '):continue
                if line[6:].strip()==b'[DONE]':break
                row=json.loads(line[6:])
                if extra:
                    if not row.get('choices'):continue
                    choice=row['choices'][0]
                    text=choice.get('delta',{}).get('content') or ''
                    done=choice.get('finish_reason') is not None
                    limited=choice.get('finish_reason')=='length'
                else:
                    text=row.get('content')
                    done=row.get('stop')
                    limited=row.get('stop_type')=='limit'
                if not isinstance(text,str):raise RuntimeError
                answer.append(text)
                if distill:
                    # Do not stream a fragment which a subsequent delimiter
                    # could retract. Bind the receipt to exactly what we show.
                    if not done:continue
                    text=visible_answer(''.join(answer))
                    answer=[text]
                chunk={'text':text}
                if done:
                    value=''.join(answer).strip()
                    chunk.update(done=True,tokens=row.get('tokens_predicted'),limit=limited,
                                 begin=begin,receipt=activity(model,value) if value else None)
                self.wfile.write(json.dumps(chunk).encode()+b'\n')
                if chunk.get('done'):break
        except ValueError:
            if not started:self.reply(400,dict(error='Please shorten your message.'))
        except (OSError,http.client.HTTPException,RuntimeError,KeyError,sqlite3.Error):
            if not started:self.reply(503,{})
        finally:
            c.close()
            slots.release()

class Server(ThreadingHTTPServer):
    def verify_request(self,request,address):
        return address[0]==self.proxy
    def process_request_thread(self,request,address):
        request.settimeout(12)
        try:
            with self.ctx.wrap_socket(request,server_side=True) as conn:
                super().process_request_thread(conn,address)
        except OSError:request.close()
    def handle_error(self,*args): pass

def main(model,proxy):
    global QUEUE
    QUEUE=open_queue(Path(os.environ['CACHE_DIRECTORY'])/'activity.sqlite3')
    if model not in ('phi','gemma'):raise ValueError
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(ROOT/'server.crt',Path(os.environ['CREDENTIALS_DIRECTORY'])/'server.key')
    with Server(('0.0.0.0',18466),Handler) as srv:
        srv.ctx=ctx
        srv.proxy=proxy
        srv.model=model
        srv.timeout=2
        proc=subprocess.Popen([ROOT/'llama-b13171/llama-server','-m',ROOT/'model.gguf',
          '--host','127.0.0.1','--port',str(PORT),'-np','2','-c','6144','-ngl','0','-t','4','-tb','4',
          '--cache-ram','0','--no-cache-prompt','--no-context-shift','--no-webui','--no-warmup'],
          env={'OMP_NUM_THREADS':'1','LD_LIBRARY_PATH':str(ROOT/'llama-b13171')+':'+str(ROOT/'deps/usr/lib/x86_64-linux-gnu')},
          stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            while proc.poll() is None:srv.handle_request()
            raise RuntimeError('inference process exited')
        finally:
            if proc.poll() is None:proc.terminate()

if __name__=='__main__':
    # Python -I omits the root-owned installation directory.
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import sealed_chat
    main(*sys.argv[1:])
