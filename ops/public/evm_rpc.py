"""ARQ EVM JSON-RPC. Only validator receipts identify accepted transactions."""
import json
import os
import re
import struct
import subprocess
import threading
from pathlib import Path

ID = 0x41525101
GAS = 10**9
TAG = b"ARQ_EVM_LIVE_V1"
VALIDATOR = Path(os.environ.get("ARQ_BIN","/opt/arq-chain/bin"))/"arq-local-validator"
SENDING = threading.BoundedSemaphore(1)
LIMIT = 2_000_000

BRIDGE_PAUSE=Path("/etc/arq-bridge.pause")

def bridge_paused():
    try:
        BRIDGE_PAUSE.lstat()
    except FileNotFoundError:
        return False
    except OSError:
        return True
    return True

def check(ok, msg="Invalid parameters"):
    if not ok:
        raise ValueError(msg)

def quantity(text):
    check(isinstance(text,str) and re.fullmatch("0x[0-9a-fA-F]{1,64}",text))
    return int(text,16)

def binary(text, size=None):
    check(isinstance(text,str) and re.fullmatch("0x(?:[0-9a-fA-F]{2})*",text))
    v = bytes.fromhex(text[2:])
    check(size is None or len(v)==size)
    return v

def body(params, protected, typed_return=False):
    check(len(params)==1+int(protected))
    raw = binary(params[0])
    if typed_return:
        check(len(raw)==7322 and raw[0]==0x7e and raw[9:13]==b"ARQ1")
    else:
        check(raw and (raw[0]==2 or raw[0]>=0xc0))
    proof = binary(params[1],34419) if protected else b""
    wire = TAG + struct.pack("<I",len(raw)) + raw + proof
    check(len(wire)<=60000,"Envelope exceeds 60,000 bytes")
    return wire

def read(path):
    return json.loads(path.read_bytes())

def finalized(row):
    item = row["evm"].copy()
    meta = dict(blockNumber=hex(row["height"]),blockHash="0x"+row["root"],transactionIndex="0x0")
    tx = dict(item.pop("transaction"),**meta)
    item.update(meta)
    for i,log in enumerate(item["logs"]):
        log.update(meta,logIndex=hex(i),transactionHash=tx["hash"],removed=False)
    if not item["logs"]:
        item["logsBloom"]="0x"+"00"*256
    return tx,item

def dispatch(method,p,view,submit):
    check(isinstance(p,list))
    constants={"eth_chainId":hex(ID),"net_version":str(ID),"eth_gasPrice":hex(GAS),
               "eth_maxPriorityFeePerGas":hex(GAS),"eth_syncing":False,"eth_accounts":[],
               "web3_clientVersion":"ARQ/EVM-1","net_listening":True}
    if method in constants:
        return constants[method]
    head=read(view/"head.json")
    height=int(head["height"])
    def number(tag):
        return height if tag in ("latest","pending","safe","finalized") else quantity(tag)
    def state(*args):
        result=json.loads(subprocess.check_output([VALIDATOR,"live-view",view,*args],
                          timeout=4,stderr=subprocess.DEVNULL))
        if not args:
            check(result["height"]==height and result["root"]=="0x"+head["root"],"Head changed, retry")
        return result
    def block(h):
        return read(view/"blocks"/f"{h}.json")
    if method=="arq_bridgeConfig":
        check(not p)
        s=state()
        paused=bridge_paused()
        return {"typedReturn":not paused and s.get("typedReturn",False),
                "returnV1":not paused and s.get("returnV1",False),"bridgePaused":paused,
                "busy":paused or bool(s.get("pendingReturn"))}
    if method=="eth_blockNumber":
        return hex(height)
    if method in ("eth_getTransactionByHash","eth_getTransactionReceipt"):
        check(len(p)==1)
        path=view/"evm"/(binary(p[0],32).hex()+".json")
        if not path.is_file():return None
        row=read(path)
        if row["height"]>height:return None
        return finalized(row)[int(method=="eth_getTransactionReceipt")]
    if method in ("eth_getBlockByNumber","eth_getBlockTransactionCountByNumber"):
        h=number(p[0])
        if not 1<=h<=height:return None
        row=block(h)
        if method=="eth_getBlockTransactionCountByNumber":return hex(int("evm" in row))
        check(len(p)==2 and type(p[1]) is bool)
        txs=[]
        if "evm" in row:txs=[finalized(row)[0] if p[1] else row["evm"]["transactionHash"]]
        parent=block(h-1)["root"] if h>1 else "00"*32
        return dict(hash="0x"+row["root"],stateRoot="0x"+row["root"],number=hex(h),
                    parentHash="0x"+parent,transactions=txs,timestamp=hex(1796864430+5*h),
                    gasLimit=hex(LIMIT),gasUsed=row.get("evm",{}).get("gasUsed","0x0"),
                    baseFeePerGas="0x0",miner="0x41525101000000000000000000000000000000fe",
                    difficulty="0x0",extraData="0x",nonce="0x0000000000000000",uncles=[])
    if method=="eth_feeHistory":
        count=quantity(p[0])
        end=number(p[1])
        check(1<=count<=128 and count<=end<=height)
        rows=[block(n) for n in range(end-count+1,end+1)]
        used=[int(r.get("evm",{}).get("gasUsed","0x0"),16) for r in rows]
        out=dict(oldestBlock=hex(end-count+1),baseFeePerGas=["0x0"]*(count+1),
                 gasUsedRatio=[g/LIMIT for g in used])
        if len(p)>2 and p[2]:
            check(isinstance(p[2],list) and len(p[2])<=100)
            out["reward"]=[[hex(GAS if g else 0)]*len(p[2]) for g in used]
        return out
    if method in ("eth_getBalance","eth_getCode","eth_getTransactionCount","arq_accountPolicy","eth_getStorageAt"):
        n=2 if method=="eth_getStorageAt" else 1
        check(len(p)==n or len(p)==n+1 and number(p[n])==height,"Latest state only")
        addr="0x"+binary(p[0],20).hex()
        snapshot=state()
        a=snapshot["accounts"].get(addr,{})
        if method=="eth_getCode":return a.get("code","0x")
        if method=="eth_getStorageAt":return "0x"+format(int(a.get("slots",{}).get(str(quantity(p[1])),0)),"064x")
        if method=="arq_accountPolicy":return "protected" if addr in snapshot["policies"] else "standard"
        if method=="eth_getBalance":return hex(int(a.get("balance",0)))
        return hex(a.get("nonce",0))
    if method in ("eth_call","eth_estimateGas"):
        check(len(p)==1 or len(p)==2 and number(p[1])==height,"Latest state only")
        tx=p[0]
        check(isinstance(tx,dict) and len(json.dumps(tx))<=120000)
        if "from" in tx:binary(tx["from"],20)
        if tx.get("to") is not None:binary(tx["to"],20)
        if "data" in tx and "input" in tx:check(tx["data"]==tx["input"])
        binary(tx.get("data",tx.get("input","0x")))
        check(quantity(tx.get("value","0x0"))%GAS==0,"wGH0ST has nine ledger decimals")
        result=state(json.dumps(tx,separators=(",",":")))
        check(result["success"],"Execution reverted")
        return result["output"] if method=="eth_call" else hex(result["gas"])
    if method=="eth_getLogs":
        filt=p[0]
        check(isinstance(filt,dict) and not set(filt)-{"fromBlock","toBlock","address","topics"})
        start,end=(number(filt.get(k,"latest")) for k in ("fromBlock","toBlock"))
        check(0<start<=end<=height and end-start<128,"Maximum range is 128 blocks")
        addrs=filt.get("address",[])
        if isinstance(addrs,str):addrs=[addrs]
        check(isinstance(addrs,list) and len(addrs)<=128)
        addrs={"0x"+binary(a,20).hex() for a in addrs}
        topics=filt.get("topics",[])
        check(isinstance(topics,list) and len(topics)<=4)
        matches=[None if t is None else {"0x"+binary(v,32).hex() for v in (t if isinstance(t,list) else [t])} for t in topics]
        logs=[]
        for h in range(start,end+1):
            row=block(h)
            if "evm" not in row:continue
            for l in finalized(row)[1]["logs"]:
                if addrs and l["address"] not in addrs:continue
                if len(matches)<=len(l["topics"]) and all(s is None or v in s for s,v in zip(matches,l["topics"])):
                    logs.append(l)
                    check(len(logs)<=1024,"Too many logs")
        return logs
    if method in ("eth_sendRawTransaction","arq_sendProtectedTransaction","arq_sendReturn"):
        check(method!="arq_sendReturn" or not bridge_paused(),"Bridge maintenance")
        wire=body(p,method=="arq_sendProtectedTransaction",method=="arq_sendReturn")
        check(SENDING.acquire(blocking=False),"Admission busy")
        try:result=submit(wire)
        finally:SENDING.release()
        if result["status"]==503 and result["body"].get("error")=="Bridge maintenance":
            raise ValueError("Bridge maintenance")
        if result["status"]==422:
            raise ValueError("ARQ preflight: "+result["body"]["error"][:100])
        check(result["status"]==200,"ARQ admission unavailable. Check transaction status before retrying.")
        item=json.loads(bytes.fromhex(result["body"]["output"]))
        return item["transactionHash"]
    raise NotImplementedError

def respond(env,view,submit):
    def error(i,c,msg):
        return dict(jsonrpc="2.0",id=i,error=dict(code=c,message=msg))
    def one(q,batch=False):
        i=None
        try:
            check(isinstance(q,dict) and q.get("jsonrpc")=="2.0" and isinstance(q["method"],str))
            i=q.get("id")
            check(i is None or type(i) in (str,int))
            check(not batch or q["method"] not in ("eth_sendRawTransaction","arq_sendProtectedTransaction","arq_sendReturn"),"Send individually")
            return dict(jsonrpc="2.0",id=i,result=dispatch(q["method"],q.get("params",[]),view,submit))
        except NotImplementedError:return error(i,-32601,"Method unavailable")
        except ValueError as e:return error(i,-32602,str(e)[:128])
        except (IndexError,KeyError,TypeError):return error(i,-32602,"Invalid parameters")
        except (OSError,subprocess.SubprocessError):return error(i,-32000,"State or execution unavailable")
    try:
        n=int(env["CONTENT_LENGTH"])
        check(0<n<=131072)
        q=json.loads(env["wsgi.input"].read(n))
        if isinstance(q,list):
            check(0<len(q)<=16)
            return [one(item,True) for item in q]
        return one(q)
    except (ValueError,RecursionError,KeyError):return error(None,-32700,"Invalid request")
