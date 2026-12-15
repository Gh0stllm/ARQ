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
const escrow=instant?'0x06749a7162b0de81ff6d28466b6f58428778a01a':'0xda369b5a2109441e9d74d9e909c65d0a661ee609';
const topic=id('Deposited(uint256,address,bytes32,uint256,uint128)');
const dir=instant?(process.env.ARQ_SCAN_HOME || '/var/lib/arq-instant-inbound'):'/var/lib/arq-inbound';
async function rpc(host, method, params=[]) {
    const res=await fetch(host,{method:'POST', headers:{'content-type':'application/json'},
        body:JSON.stringify({id:1,jsonrpc:'2.0',method,params}),signal:AbortSignal.timeout(12000)});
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
    await prove(r.logs.find(l=>l.address.toLowerCase()===escrow && l.topics[0]===topic),true);
}else{
    const cursor=dir+'/cursor';
    let lastCheck=0;
    for(;;){
        try{
            const head=Number(BigInt(await query('eth_blockNumber')))-10;
            const first=138349836 // independently checked paused, nonce 0 at this block
            let from=existsSync(cursor)?Number(readFileSync(cursor,'utf8')):(instant?first:head-100)
            // An empty escrow may checkpoint without querying historical logs.
            // A nonzero nonce always requires replay of the missing interval.
            if(instant && head-from>60){
                const before=await agree(head)
                const calls=[primary,secondary].map(host=>rpc(host,'eth_call',[
                    {to:escrow,data:id('depositNonce()').slice(0,10)},toQuantity(head)]))
                const [a,b]=await Promise.all(calls)
                assert.equal(a,b,'nonce mismatch')
                assert.match(a,/^0x[0-9a-f]{64}$/)
                if(BigInt(a)===0n){
                    assert.equal((await agree(head)).hash,before.hash)
                    from=head+1
                    save(cursor,String(from))
                }
            }
            assert(Number.isSafeInteger(from)&&from>=(instant?first:0),'invalid cursor')
            const end=Math.min(from+(instant?39:499),head);
            if(from<=end){
                const logs=await query('eth_getLogs',[{address:escrow,topics:[topic],fromBlock:toQuantity(from),toBlock:toQuantity(end)}]);
                if(instant){
                    const other=await rpc(secondary,'eth_getLogs',[{address:escrow,topics:[topic],fromBlock:toQuantity(from),toBlock:toQuantity(end)}]);
                    const ordered=rows=>rows.map(l=>[l.blockHash,l.transactionHash,l.logIndex,l.topics,l.data]);
                    assert.deepEqual(ordered(logs),ordered(other),'deposit logs disagree');
                }
                for(const log of logs)await prove(log,false);
                save(cursor,String(end+1));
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
