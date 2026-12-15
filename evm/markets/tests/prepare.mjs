import assert from 'node:assert/strict'
import {factory,market} from '../compile.mjs'
import {toBeHex} from 'ethers'
import {prepare} from '../prepare.mjs'
const owner='0x'+'31'.repeat(20),pad='0x'+'32'.repeat(20),pool='0x'+'33'.repeat(20)
const replies={eth_chainId:'0x41525101',arq_accountPolicy:'protected',eth_blockNumber:'0x12345',eth_estimateGas:'0x18a00',
 eth_getBalance:'0x1000000000000000000',eth_getTransactionCount:'0x6'}
const rpc=async(method,args)=>{
 if(method==='eth_getCode')return args[0]===pad?factory.runtime:market.runtime
 if(method==='eth_call')return args[0].to===pad?factory.abi.encodeFunctionResult('marketOf',[pool]):
  args[0].to===pool?market.abi.encodeFunctionResult('quote',[1000000n]):toBeHex(1,32)
 assert(Object.hasOwn(replies,method));return replies[method]
}
const request={action:'buy',factory:pad,market:pool,ticker:'ORB',amount:1000000000n,slippageBps:50}
const trade=await prepare(rpc,owner,request)
assert.equal(trade.minimum,995000n)
assert.equal(trade.transaction.value,10n**18n)
assert.equal(trade.transaction.to,pool)
assert.equal((await prepare(rpc,owner,{...request,action:'sell'})).transaction.value,0n)
for(const [k,v] of Object.entries({arq_accountPolicy:'standard',eth_chainId:'0x1',eth_call:'0x',eth_getCode:'0x',eth_estimateGas:'0x200000',eth_getBalance:'0x0'})){
 await assert.rejects(prepare((m,a)=>k===m?v:rpc(m,a),owner,request))
}
await assert.rejects(prepare(rpc,owner,{...request,market:owner}))
await assert.rejects(prepare(rpc,owner,{...request,floor:1000001n}))
assert.equal((await prepare(rpc,owner,{...request,floor:999999n})).minimum,999999n)
console.log('Unsigned transaction preparation and refusal checks passed')
