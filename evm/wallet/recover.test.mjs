import {test} from 'node:test'
import assert from 'node:assert/strict'
import {id,zeroPadValue,toBeHex} from 'ethers'
import {confirmApproval,locateMined,submitOnce} from './recover.mjs'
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

const spec={hash,owner:tx.from,token,box,amount:10n**18n,previous:0n}
const event={address:token,topics:[id('Approval(address,address,uint256)'),zeroPadValue(tx.from,32),zeroPadValue(box,32)],data:toBeHex(spec.amount,32)}
const valid={...receipt,from:tx.from,to:token,logs:[event]}
test('waits for stale allowance reads without retrying a transaction',async()=>{
 const reads=[0n,0n,spec.amount],delays=[]
 await confirmApproval(valid,spec,()=>reads.shift(),ms=>delays.push(ms))
 assert.deepEqual(delays,[450,450])
 assert.equal(reads.length,0)
 let n=0
 await assert.rejects(confirmApproval(valid,spec,()=>{n++;return 0n},()=>{}),/out of date/)
 assert.equal(n,10)
 await assert.rejects(confirmApproval(valid,spec,()=>1n),/Allowance changed/)
 await assert.rejects(confirmApproval(valid,spec,()=>{throw Error('account changed')}),/account changed/)
})
test('rejects failed or mismatched approval receipts before polling',async()=>{
 for(const change of [{from:box},{to:box},{transactionHash:toBeHex(0,32)},{status:'0x0'},{logs:[]},{logs:[event,event]},
  ...[{removed:true},{address:box},{data:toBeHex(1n,32)},{topics:[...event.topics].reverse()},
   {topics:[event.topics[0],event.topics[2],event.topics[1]]}].map(fields=>({logs:[{...event,...fields}]}))]){
  await assert.rejects(confirmApproval({...valid,...change},spec,()=>assert.fail('unexpected read')),/receipt mismatch/)
 }
})
