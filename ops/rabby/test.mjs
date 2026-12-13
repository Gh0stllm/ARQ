import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {projection,TOKEN,alias} from './view.mjs'
const id='12'.repeat(32)
const addr=alias(id)
const output=['100','ab'.repeat(32),'cd'.repeat(32),'ef'.repeat(32),'3','0,1,2'].join(' ')+'\n'+[id,addr.slice(2),'100000000000000000','12345000000'].join(' ')
const code=Buffer.from(readFileSync((process.env.DIST||'dist')+'/watch.hex','utf8'),'hex')
const {rpc}=await projection(output,100,code)
test('Rabby custom chain and 9 to 18 decimal scaling',async()=>{
 assert.equal(await rpc('eth_chainId',[]),'0x415251')
 assert.equal(await rpc('net_version',[]),'4280913')
 assert.equal(BigInt(await rpc('eth_getBalance',[addr,'latest'])),100000000n*10n**18n)
 assert.equal(await rpc('eth_getBalance',['0x'+id.slice(0,40),'latest']),'0x0')
 assert.notEqual(alias('ab'.repeat(12)+id.slice(24)),addr)
 await assert.rejects(projection(output+'\n'+output.split('\n')[1],100,code))
})
test('Solidity view executes static EVM bytecode',async()=>{
 const call=data=>rpc('eth_call',[{to:TOKEN,data},'latest'])
 assert.equal(BigInt(await call('0x313ce567')),9n)
 assert.equal(BigInt(await call('0x70a08231'+addr.slice(2).padStart(64,'0'))),12345000000n)
 assert.equal(BigInt(await call('0x70a08231'+'00'.repeat(32))),0n)
 assert.match(Buffer.from((await call('0x95d89b41')).slice(2),'hex').toString(),/wGH0ST/)
 await assert.rejects(call('0xdeadbeef'))
})
test('no signing, transfer, deployments or forged overrides',async()=>{
 for(const method of ['eth_sendRawTransaction','eth_sign','personal_sign','eth_sendTransaction','wallet_sendCalls','eth_estimateGas','eth_signTypedData_v4','eth_sendUserOperation']){
  await assert.rejects(rpc(method,['0x01']))
 }
 await assert.rejects(rpc('eth_call',[{data:'0x00'}]))
 await assert.rejects(rpc('eth_call',[{to:TOKEN,data:'0x313ce567'},'latest',{}]))
 await assert.rejects(rpc('eth_getBalance',[addr,'0x0']))
 await assert.rejects(rpc('eth_getBalance',['0x'+id]))
})
