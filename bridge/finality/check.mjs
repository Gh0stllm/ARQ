import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {toBeHex} from 'ethers';
import {verifyBundle,nativeCheck} from './offline.mjs';
import {checkpoint,historyAddress,finalizedExecution,encodeHeader} from './finality.mjs';
const [proofFile]=process.argv.slice(2);
assert(proofFile,'supply the assertion and Robinhood header proof JSON');
const proof=JSON.parse(readFileSync(proofFile));
async function json(url,options={}){const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});assert(r.ok,'upstream HTTP '+r.status);return r.json();}
const beacon=process.env.ETH_BEACON_URL||'https://ethereum-beacon-api.publicnode.com';
async function rpc(method,params){const r=await json(process.env.ETH_RPC_URL||'https://ethereum-rpc.publicnode.com',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});assert(!r.error,r.error?.message);return r.result;}
const [bootstrap,update,h]=await Promise.all([json(beacon+'/eth/v1/beacon/light_client/bootstrap/'+checkpoint.root),json(beacon+'/eth/v1/beacon/light_client/finality_update'),rpc('eth_getBlockByHash',[proof.ethereum_block,false])]);
const first=Math.floor(checkpoint.slot/8192);
const count=Math.floor(Number(update.data.signature_slot)/8192)-first;
assert(count>=0 && count<=12,'checkpoint outside configured sync range');
const changes=count?await json(beacon+'/eth/v1/beacon/light_client/updates?start_period='+first+'&count='+count):[];
const verified=await finalizedExecution(bootstrap,changes,update);
const number=Number(h.number);
assert(number<=verified.blockNumber && verified.blockNumber-number<=8191);
let witness;
if(number<verified.blockNumber){
    // Some public execution nodes prune proof state within two epochs.
    try {witness=await rpc('eth_getProof',[historyAddress,[toBeHex(number%8191,32)],toBeHex(verified.blockNumber)]);}
    catch {witness=null;}
}
const headers=[];
if(!witness && number!==verified.blockNumber){
    // Validate every parent hash; fetching the headers from an untrusted node is sufficient.
    for(let n=verified.blockNumber;n>=number;n-=12){
        const ns=Array.from({length:Math.min(12,n-number+1)},(_,i)=>n-i);
        const batch=await Promise.all(ns.map(async x=>{
            if(x===number)return encodeHeader(h);
            const tag=toBeHex(x).replace(/^0x0(?=[0-9a-f])/,'0x');
            const block=await rpc('eth_getHeaderByNumber',[tag]).catch(()=>rpc('eth_getBlockByNumber',[tag,false]));
            return encodeHeader(block);
        }));
        headers.push(...batch);
    }
}
const ethereum={bootstrap,committeeUpdates:changes,finality:update,number,header:encodeHeader(h),witness,headers};
const escrow=process.argv[4];
assert.equal(Boolean(process.argv[3]),Boolean(escrow),'supply both deposit proof and enrolled lockbox');
const bundle={ethereum,assertion:proof,...(escrow?{deposit:JSON.parse(readFileSync(process.argv[3]))}:{})};
const result=await verifyBundle(bundle,undefined,escrow,nativeCheck);
if(process.env.ARQ_FINALITY_EVIDENCE)writeFileSync(process.env.ARQ_FINALITY_EVIDENCE,JSON.stringify(bundle));
console.log(JSON.stringify(result,null,2));
