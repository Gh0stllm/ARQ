// Read-only. Run after verifying the factory deployment.
import assert from 'node:assert/strict'
import {id,keccak256,getAddress,getCreateAddress,ZeroAddress} from 'ethers'
import {rpc,verified} from './verified-transaction.mjs'
import {expectedFactory} from './release.mjs'
import {factory,market} from './compile.mjs'
import {supply} from './web/math.mjs'
const hash=process.argv[2]
const {tx,r,height,seats}=await verified(hash)
assert(tx.to===expectedFactory&&tx.value===0n&&tx.gasLimit<=1100000n)
assert(getCreateAddress({from:tx.from,nonce:1})===expectedFactory)
assert.equal(await rpc('arq_accountPolicy',[tx.from]),'protected')
const [name,ticker,deadline]=factory.abi.decodeFunctionData('launch',tx.data)
assert(name==='Luma'&&ticker==='LUMA'&&deadline>=BigInt(height)&&deadline<=BigInt(height)+60n)
assert.equal(tx.data,factory.abi.encodeFunctionData('launch',[name,ticker,deadline]))
assert.equal(keccak256(await rpc('eth_getCode',[expectedFactory,'latest'])),factory.hash)
const read=async(to,contract,fn,args=[])=>{
 const result=await rpc('eth_call',[{to,data:contract.abi.encodeFunctionData(fn,args)},'latest'])
 return contract.abi.decodeFunctionResult(fn,result)[0]
}
const address=await read(expectedFactory,factory,'marketOf',[id(ticker)])
assert.notEqual(address,ZeroAddress)
assert.equal(keccak256(await rpc('eth_getCode',[address,'latest'])),market.hash)
assert.equal(r.logs.length,2)
const [mint,event]=r.logs
assert.equal(getAddress(mint.address),address)
assert.equal(getAddress(event.address),expectedFactory)
const m=market.abi.parseLog(mint),l=factory.abi.parseLog(event)
assert(m.name==='Transfer'&&m.args[0]===ZeroAddress&&m.args[1]===address&&m.args[2]===supply)
assert(l.name==='Launched'&&l.args[0]===tx.from&&l.args[1]===address&&l.args[2]===name&&l.args[3]===ticker)
for(const [fn,value] of [['name',name],['symbol',ticker],['decimals',9n],['totalSupply',supply],['MAX_RESERVE',10000000000n],['VIRTUAL',1000000000000n]]){
 assert.equal(await read(address,market,fn),value)
}
console.log(JSON.stringify({name,ticker,address,hash,height,root:r.blockHash,seats,factory:expectedFactory,runtime:market.hash,initialInventory:String(supply),decimals:9}))
