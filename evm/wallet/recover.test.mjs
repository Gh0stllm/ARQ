import {test} from 'node:test'
import assert from 'node:assert/strict'
import {locateMined,submitOnce} from './recover.mjs'
const token='0x'+'aa'.repeat(20),box='0x'+'bb'.repeat(20),hash='0x'+'33'.repeat(32)
const tx={from:'0x'+'11'.repeat(20),nonce:'0x3',to:token,data:'0x095ea7b3'}
const mined={...tx,hash,input:tx.data,blockHash:hash,value:'0x0'}
const receipt={status:'0x1',transactionHash:hash,blockHash:hash,blockNumber:'0xff'}
function lookup(overrides={},request=tx){
 const state={eth_chainId:'0x1237',eth_getTransactionCount:'0x4',eth_blockNumber:'0x100',eth_getLogs:[{transactionHash:hash}],
  eth_getTransactionByHash:mined,eth_getTransactionReceipt:receipt,eth_getBlockByNumber:{hash},...overrides}
 return locateMined(async method=>state[method],request,token,box)
}
test('recovers a timed out approval and a delayed deposit without reissuing either',async()=>{
 let sends=0
 const delay=()=>new Promise(r=>setTimeout(r,2))
 assert.equal(await submitOnce(async()=>{sends++;throw Error('Fail to create')},()=>lookup(),delay),hash)
 const deposit={...tx,to:box,data:'0xc9630cb0'}
 assert.equal(await submitOnce(()=>{sends++;return new Promise(()=>{})},()=>lookup({eth_getTransactionByHash:{...mined,to:box,input:deposit.data}},deposit),delay),hash)
 assert.equal(sends,2)
})
test('rejects conflicting calldata, stale nonce, orphaned block, wrong chain and failed receipt',async()=>{
 await assert.rejects(lookup({eth_getTransactionByHash:{...mined,input:'0x00'}}))
 await assert.rejects(lookup({eth_chainId:'0x1'}))
 for(const override of [{eth_getTransactionCount:'0x3'},{eth_getBlockByNumber:{hash:'0x99'}},{eth_getTransactionReceipt:{...receipt,status:'0x0'}},{eth_getTransactionByHash:{...mined,nonce:'0x2'}}]){
  assert.equal(await lookup(override),null)
 }
})
test('explicit user rejection is final',async()=>{
 const rejected=Object.assign(Error('User denied'),{code:4001})
 await assert.rejects(submitOnce(async()=>{throw rejected},async()=>hash,()=>new Promise(r=>setTimeout(r,2))),{code:4001})
})
