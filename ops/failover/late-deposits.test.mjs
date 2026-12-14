import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {inspect,decodeLate} from './late-deposits.mjs'
const {ethers:e}=createRequire(new URL('../../bridge/robinhood/package.json',import.meta.url))('ethers')
const address='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const payer='0x'+'11'.repeat(20)
const dest=e.concat([e.toUtf8Bytes('ARQ-EVM-0001'),payer])
const iface=new e.Interface(['event Deposited(uint256 indexed nonce,address indexed payer,bytes32 indexed arqRecipient,uint256 tokenAmount,uint128 units)'])
function sample(amount=1000000000n){
  return {address,index:1,blockNumber:102,blockHash:e.id('102'),transactionHash:e.id('tx'),
          ...iface.encodeEventLog('Deposited',[7n,payer,dest,amount,1n])}
}
test('preserve alias bytes and reject wrong route, precision and nonce',()=>{
  const log=sample()
  const row=decodeLate(log,7n)
  assert(row.alias)
  assert.equal(row.arqRecipient,dest)
  for(const bad of [{...log,address:payer},{...log,removed:true},sample(2n)]){
    assert.throws(()=>decodeLate(bad,7n))
  }
  assert.throws(()=>decodeLate(log,6n))
})
test('detect skipped events, noncanonical receipts and head changes',async()=>{
  const log=sample()
  const rpc={
    send:async()=>4663n, getBlock:async n=>({hash:e.id(String(n==='latest'?103:n)),number:103}),
    call:async()=>e.toBeHex(7n,32),getLogs:async()=>[log],
    getTransactionReceipt:async()=>({status:1,blockHash:log.blockHash,blockNumber:102,logs:[log]})
  }
  const run=extra=>inspect({...rpc,...extra},100,e.id('100'),6n)
  assert.equal((await run({})).late.length,1)
  await assert.rejects(run({getLogs:async()=>[]}))
  await assert.rejects(run({getLogs:async()=>[log,log]}))
  await assert.rejects(run({getTransactionReceipt:async()=>null}))
  await assert.rejects(run({getBlock:async()=>({number:103,hash:e.id('fork')})}))
})
