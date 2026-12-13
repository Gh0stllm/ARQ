"""Loopback-only EVM staging gateway. All admission decisions come from the validator."""
from http.server import BaseHTTPRequestHandler,HTTPServer
from pathlib import Path
import json, tempfile, threading, re

TAG=b'ARQ_EVM_BATCH_V1'
GAS=10**9
CHAIN_ID=0x41525105

def proposal(items):
    return TAG+json.dumps(items,separators=(',',':')).encode()

def require(ok,msg='invalid params'):
    if not ok:raise ValueError(msg)

class Gateway:
    def __init__(self,run,db,limit):
        self.limit=limit
        self.run=run
        self.db=db
        self.pending=[]
        self.receipts={}
        self.lock=threading.RLock()
        self.view=None
        self.head=None
        self.gas=0

    def publish(self,h,root,prev):
        # The driver calls this after quorum, never after a speculative preview.
        with self.lock:
            view=json.loads(self.run('evm-view',self.db))
            require(view['history'][str(h-1)]=='0x'+prev,'wrong parent')
            txs=[]
            for idx,item in enumerate(view['receipts']):
                tid=item['transactionHash']
                txs.append(tid)
                self.gas+=int(item['gasUsed'],16)
                self.receipts[tid]={**item,'blockHash':'0x'+root,'blockNumber':hex(h),
                    'transactionIndex':hex(idx),'effectiveGasPrice':hex(GAS)}
            self.head={'hash':'0x'+root,'stateRoot':'0x'+root,'number':hex(h),'parentHash':'0x'+prev,
                'transactions':txs,'timestamp':hex(1800000000+h*5),'gasLimit':hex(self.limit),
                'gasUsed':view['receipts'][-1]['cumulativeGasUsed'] if txs else '0x0','baseFeePerGas':'0x0'}
            self.pending.clear()
            self.view=view

    def dispatch(self,method,p):
        require(type(p)==list)
        if method=='eth_chainId':return hex(CHAIN_ID)
        if method=='net_version':return str(CHAIN_ID)
        if method in ('eth_gasPrice','eth_maxPriorityFeePerGas'):return hex(GAS)
        if method=='eth_syncing':return False
        require(self.head is not None,'waiting for activation')
        if method=='eth_blockNumber':return self.head['number']
        if method=='eth_getBlockByNumber':
            require(len(p)==2 and not p[1] and p[0] in ['latest','finalized',self.head['number']])
            return self.head
        if method=='eth_getTransactionReceipt':
            require(len(p)==1)
            return self.receipts.get(p[0])
        if method in ('eth_getBalance','eth_getCode','eth_getTransactionCount','arq_accountPolicy'):
            require(1<=len(p)<=2 and re.fullmatch('0x[0-9a-fA-F]{40}',p[0]))
            if len(p)==2:require(p[1] in ['latest','finalized',self.head['number']])
            addr=p[0].lower()
            acct=self.view['accounts'].get(addr,{})
            if method=='eth_getCode':return acct.get('code','0x')
            if method=='arq_accountPolicy':return 'protected' if addr in self.view['policies'] else 'standard'
            if method=='eth_getBalance':return hex(int(acct.get('balance','0')))
            return hex(acct.get('nonce',0))
        if method in ('eth_call','eth_estimateGas'):
            require(1<=len(p)<=2 and isinstance(p[0],dict))
            if len(p)==2:require(p[1] in ['latest','finalized',self.head['number']])
            raw=json.dumps(p[0],separators=(',',':'))
            require(len(raw)<60000)
            result=json.loads(self.run('evm-view',self.db,raw))
            require(result['success'],'execution reverted')
            return result['output'] if method=='eth_call' else hex(result['gas'])
        if method in ('eth_sendRawTransaction','arq_sendProtectedTransaction'):
            protected=method.startswith('arq_')
            require(len(p)==(2 if protected else 1) and all(isinstance(s,str) for s in p))
            require(len(self.pending)<64,'trial queue full')
            entry={'raw':p[0]}
            if protected:entry['proof']=p[1]
            with tempfile.NamedTemporaryFile() as f:
                f.write(proposal(self.pending+[entry]))
                f.flush()
                preview=json.loads(self.run('evm-preview',self.db,f.name))
            self.pending.append(entry)
            return preview['receipts'][-1]['transactionHash']
        raise ValueError('unsupported method')

    def serve(self):
        gateway=self
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_POST(self):
                response={'jsonrpc':'2.0','id':None}
                try:
                    n=int(self.headers['Content-Length'])
                    require(0<n<=400000 and self.path=='/')
                    msg=json.loads(self.rfile.read(n))
                    require(msg['jsonrpc']=='2.0')
                    response['id']=msg['id']
                    with gateway.lock:
                        response['result']=gateway.dispatch(msg['method'],msg.get('params',[]))
                except Exception as e:
                    response['error']={'code':-32000,'message':str(e)[:200]}
                raw=json.dumps(response).encode()
                self.send_response(200)
                self.send_header('Content-Type','application/json')
                self.send_header('Content-Length',str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
        server=HTTPServer(('127.0.0.1',0),Handler)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        return server
