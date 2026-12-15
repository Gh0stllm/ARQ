import {matchLogs,validateSequence} from './deposit-range.mjs';
import assert from 'node:assert/strict';
import {Trie} from '@ethereumjs/trie';
import {concat, encodeRlp, getBytes, hexlify, id, toBeHex, toQuantity} from 'ethers';
import {encodeHeader} from './execution-header.mjs';
import {verifyTenConfirmations} from './ten-confirmations.mjs';
import {existsSync, readFileSync, writeFileSync, renameSync, linkSync, unlinkSync, openSync, fsyncSync, closeSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const primary='https://rpc.mainnet.chain.robinhood.com';
const secondary='https://robinhood-rpc.publicnode.com';
const instant=process.argv[2]==='--instant'
assert(!process.argv[2]||instant||process.argv[2]==='test','unknown scanner mode')
const escrow=instant?'0x832702ba2a6f584dd1fbb8c6659b766fb192a348':'0xda369b5a2109441e9d74d9e909c65d0a661ee609';
const topic=id('Deposited(uint256,address,bytes32,uint256,uint128)');
const dir=instant?(process.env.ARQ_SCAN_HOME || '/var/lib/arq-instant-inbound'):'/var/lib/arq-inbound';
async function rpc(host, method, params=[], attempt=0) {
    const res=await fetch(host,{method:'POST', headers:{'content-type':'application/json'},
        body:JSON.stringify({id:1,jsonrpc:'2.0',method,params}),signal:AbortSignal.timeout(12000)});
    if(res.status===429 && attempt<4){
        await res.body?.cancel()
        await delay(Math.max(1000*(2**attempt),1000*Number(res.headers.get('retry-after')||0)))
        return rpc(host,method,params,attempt+1)
    }
    assert(res.ok,method+' '+new URL(host).hostname+' HTTP '+res.status);
    const response=await res.json();
    assert(!response.error && response.result!=null, method+' unavailable');
    return response.result;
}
const query=(method,params)=>rpc(primary,method,params);
const block=(height,host=primary)=>rpc(host,'eth_getBlockByNumber',[toQuantity(height),false]);
const quantity=n=>BigInt(n)===0n?'0x':toBeHex(BigInt(n));
function receipt(r) {
    const payload=encodeRlp([quantity(r.status),quantity(r.cumulativeGasUsed),r.logsBloom,
        r.logs.map(log=>[log.address,log.topics,log.data])]);
    return Number(r.type)?concat([toBeHex(BigInt(r.type)),payload]):payload;
}
function save(file,data,immutable=false){
    const temp=file+'.'+process.pid+'.next';
    writeFileSync(temp,data,{flush:true,mode:0o644});
    if(immutable){
        try {linkSync(temp,file);}
        catch(error){if(error.code!=='EEXIST')throw error;assert.equal(readFileSync(file,'utf8'),data);}
        finally{unlinkSync(temp);}
    } else renameSync(temp,file);
    const fd=openSync(file.slice(0,file.lastIndexOf('/')),'r');
    try{fsyncSync(fd);}finally{closeSync(fd);}
}
async function agree(n){
    const [a,b]=await Promise.all([block(n),block(n,secondary)]);
    assert.equal(a.hash,b.hash,'Robinhood providers disagree');
    assert.equal(Number(a.number),n);
    assert.equal(Number(b.number),n);
    return a;
}
async function prove(log, dryRun){
    const height=Number(log.blockNumber), anchorHeight=height+10;
    const anchor=await agree(anchorHeight);
    const headers=[];
    for(let n=anchorHeight;n>=height;n-=4){
        const group=await Promise.all(Array.from({length:Math.min(4,n-height+1)},(_,i)=>block(n-i)));
        headers.push(...group.map(encodeHeader));
    }
    const receipts=await query('eth_getBlockReceipts',[toQuantity(height)]);
    const trie=new Trie();
    for(const r of receipts){
        assert.equal(r.blockHash,log.blockHash);
        await trie.put(getBytes(encodeRlp(quantity(r.transactionIndex))),getBytes(receipt(r)));
    }
    const target=receipts.find(r=>r.transactionHash===log.transactionHash);
    const index=target.logs.findIndex(l=>l.logIndex===log.logIndex && l.address.toLowerCase()===escrow && l.topics[0]===topic);
    assert(index>=0 && Number(target.status)===1);
    const key=getBytes(encodeRlp(quantity(target.transactionIndex)));
    const proof={headers,receipt:{transaction_index:Number(target.transactionIndex),log_index:index,
        receipt:receipt(target),nodes:(await trie.createProof(key)).map(x=>hexlify(x))}};
    const deposit=verifyTenConfirmations(proof,{number:anchorHeight,hash:anchor.hash},escrow);
    assert.equal(deposit.payer.toLowerCase(),'0x'+log.topics[2].slice(-40));
    assert.equal(deposit.recipient,log.topics[3]);
    const bundle={policy:'robinhood-rpc-agreement-10-v1',anchorHeight,proof};
    if(dryRun){console.log(JSON.stringify(deposit));return;}
    save((instant && process.env.ARQ_SCAN_HOME ? dir+'/anchors/' : '/var/lib/arq-rh-anchors/')+anchorHeight,anchor.hash+'\n',true);
    const job={hash:target.transactionHash,nonce:BigInt(log.topics[1]).toString(),deposit,bundle};
    save(dir+'/jobs/'+deposit.id.slice(2)+'.json',JSON.stringify(job),true);
}
async function checkNetwork(){
    for(const host of [primary,secondary])assert.equal(BigInt(await rpc(host,'eth_chainId')),4663n);
}
await checkNetwork();
if(process.argv[2]==='test'){
    const r=await query('eth_getTransactionReceipt',['0x03d2eae75e131a9b019badf911352de32f9d9cffe297a7daba7f89926828e165']);
    const other=await rpc(secondary,'eth_getTransactionReceipt',[r.transactionHash])
    matchLogs(r.logs,other.logs)
    await prove(r.logs.find(l=>l.address.toLowerCase()===escrow && l.topics[0]===topic),true);
}else{
    const cursor=dir+'/cursor';
    let lastCheck=0;
    for(;;){
        try{
            const head=Number(BigInt(await query('eth_blockNumber')))-10;
            const first=138502760 // independently checked paused, nonce 0 at this block
            // The position pairs the next block with the last proved nonce.
            // An interrupted import regenerates identical jobs before advancing it.
            const position=dir+'/position.json'
            const saved=instant&&existsSync(position)?JSON.parse(readFileSync(position,'utf8')):null
            const point=saved?.escrow===escrow?saved:null
            let from=instant?(point?.from??first):(existsSync(cursor)?Number(readFileSync(cursor,'utf8')):head-100)
            assert(Number.isSafeInteger(from)&&from>=(instant?first:0),'invalid cursor')
            let end=instant?head:Math.min(from+499,head)
            if(from<=end){
                const filter={address:escrow,topics:[topic]}
                const range=(a,b)=>[{...filter,fromBlock:toQuantity(a),toBlock:toQuantity(b)}]
                if(instant){
                    const check=[{to:escrow,data:id('depositNonce()').slice(0,10)},toQuantity(head)]
                    const [a,b]=await Promise.all([primary,secondary].map(host=>rpc(host,'eth_call',check)))
                    assert.match(a,/^0x[0-9a-f]{64}$/)
                    assert.equal(a,b,'deposit counters disagree')
                    const last=BigInt(point?.nonce??'0'),now=BigInt(a)
                    if(now!==last){
                        const logs=[]
                        for(let n=from;n<=head;n+=499){
                            logs.push(...await query('eth_getLogs',range(n,Math.min(head,n+498))))
                        }
                        validateSequence(last,now,logs)
                        // PublicNode restricts historical log ranges. Check the
                        // exact secondary receipt even if this job is hours old.
                        for(const log of logs){
                            const r=await rpc(secondary,'eth_getTransactionReceipt',[log.transactionHash])
                            assert.equal(r.blockHash,log.blockHash)
                            assert.equal(Number(r.status),1)
                            matchLogs([log],r.logs.filter(l=>l.logIndex===log.logIndex))
                            await prove(log,false)
                        }
                    }
                    save(position,JSON.stringify({escrow,from:head+1,nonce:String(now)}))
                }else{
                    for(const log of await query('eth_getLogs',range(from,end)))await prove(log,false)
                    save(cursor,String(end+1))
                }
            }
            if(end===head&&from<=head+1){
                    if(Date.now()-lastCheck>12000){
                        await agree(head);
                        lastCheck=Date.now();
                    }
                    save(dir+'/status.json',JSON.stringify({height:head,at:Date.now(),escrow,active:true}));
            }else if(from<=end)continue;
        }catch(e){console.error('Deposit scan paused',e.message.slice(0,160));await delay(5000);}
        await delay(instant?2650:1100);
    }
}
