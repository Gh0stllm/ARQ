// Public, unsigned Rabby preview only. Never requests a signature.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ml_dsa65} from '@noble/post-quantum/ml-dsa.js'
import {getAddress} from 'ethers'

export function inspect(tx){
 const {chainId,from,to,value,nonce,gas,data}=tx
 assert.deepEqual(Object.keys(tx).sort(),[...['chainId','from','to','value','nonce','gas','data'],
   ...('gasPrice' in tx?['gasPrice']:['maxFeePerGas','maxPriorityFeePerGas'])].sort())
 assert.equal(Number(chainId),1095913729)
 const sender=getAddress(from)
 assert.equal(to.toLowerCase(),'0x41525101000000000000000000000000000000fc')
 assert([136968n,205452n].includes(BigInt(gas)))
 assert.equal(BigInt(tx.gasPrice??tx.maxFeePerGas),1000000000n)
 assert.equal(BigInt(tx.gasPrice??tx.maxPriorityFeePerGas),1000000000n)
 assert(/^0x41525131[0-9a-fA-F]{14488}$/.test(data))
 const payload=Buffer.from(data.slice(10),'hex')
 const decoded=Buffer.from(payload.toString('utf8'),'base64')
 assert.deepEqual(Buffer.from(decoded.toString('base64')),payload)
 const wire=decoded.subarray(1952)
 assert.equal(wire.length,3481)
 assert.equal(wire.readUInt16LE(0),1)
 assert.equal(wire.subarray(2,34).toString('hex'),'72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f')
 assert.equal(wire.subarray(34,46).toString(),'ARQ-EVM-0001')
 const addr=Buffer.from(sender.slice(2),'hex')
 assert.deepEqual(wire.subarray(46,66),addr)
 assert.equal(wire.readBigUInt64LE(66),BigInt(nonce))
 assert.equal(wire.readBigUInt64LE(74),0n)
 assert.equal(wire.readBigUInt64LE(82),2n**64n-1n)
 assert.equal(wire.readBigUInt64LE(90),5981n)
 assert.equal(wire.readBigUInt64LE(98),1n)
 assert.equal(wire.readBigUInt64LE(106),0n)
 assert.equal(wire[114],10)
 assert.equal(wire.subarray(115,135).toString('hex'),'da369b5a2109441e9d74d9e909c65d0a661ee609')
 assert.deepEqual(wire.subarray(135,155),addr)
 const units=wire.readBigUInt64LE(155)+(wire.readBigUInt64LE(163)<<64n)
 assert(units>0n && units+5981n<2n**128n)
 assert.equal(BigInt(value),(units+5981n)*1000000000n)
 assert.equal(wire[171],1)
 const context=Buffer.from('ARQ_TX_V1')
 assert(ml_dsa65.verify(wire.subarray(172),Buffer.concat([context,wire.subarray(0,171)]),decoded.subarray(0,1952),{context}))
 return {sender,units,nonce:BigInt(nonce),limit:BigInt(gas)}
}
if(process.argv[2]==='--check'){
 try{inspect(JSON.parse(readFileSync(0,'utf8')))}catch{console.error('Unrecognized return. Leave Rabby unchanged.');process.exitCode=1}
}
