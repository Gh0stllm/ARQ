// Read-only deployment check. Takes the EVM transaction hash, never key material.
import assert from 'node:assert/strict'
import {Transaction,keccak256,getAddress,getCreateAddress,zeroPadValue,toBeHex} from 'ethers'
import {certify,fetchCertificate} from '../wallet/certificates.mjs'
import {chain} from '../epoch-certificate.mjs'
import {activation,expectedFactory} from './release.mjs'
import {factory} from './compile.mjs'
const hash=process.argv[2]
assert(/^0x[a-f0-9]{64}$/.test(hash),'Provide the confirmed deployment transaction hash')
async function rpc(method,params=[]){
 const r=await fetch('https://rpc.arq.fyi/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{'content-type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})})
 assert(r.ok)
 const msg=await r.json()
 assert(!msg.error&&msg.id===1)
 return msg.result
}
assert.equal(await rpc('eth_chainId'),'0x41525101')
const r=await rpc('eth_getTransactionReceipt',[hash])
assert(r&&r.transactionHash===hash&&r.status==='0x1'&&r.to===null&&getAddress(r.contractAddress)===expectedFactory)
const height=Number(BigInt(r.blockNumber))
assert(height>=activation)
const proof=await fetchCertificate('https://signer.arq.fyi/v1/blocks/'+height+'/finality/certificate.bin')
const {seats,body}=certify(proof,{chain,height,root:r.blockHash.slice(2)})
assert(new Set(seats).size>=8)
const tag=Buffer.from('ARQ_EVM_LIVE_V1'),buf=Buffer.from(body)
assert(buf.subarray(0,tag.length).equals(tag))
const offset=tag.length+4,size=buf.readUInt32LE(tag.length)
assert.equal(buf.length,offset+size+34419)
const tx=Transaction.from('0x'+buf.subarray(offset,offset+size).toString('hex'))
assert(tx.hash===hash&&tx.from===getAddress(r.from)&&tx.to===null&&tx.nonce===1&&tx.type===0)
assert(tx.data===factory.code&&tx.chainId===0x41525101n&&tx.value===0n&&tx.gasPrice===1000000000n&&tx.gasLimit<=1700000n)
assert(getCreateAddress({from:tx.from,nonce:tx.nonce})===expectedFactory)
assert.equal(await rpc('arq_accountPolicy',[tx.from]),'protected')
assert.equal(await rpc('eth_call',[{to:'0x41525101000000000000000000000000000000fb',data:zeroPadValue(tx.from,32)},'latest']),toBeHex(1,32))
assert.equal(keccak256(await rpc('eth_getCode',[expectedFactory,'latest'])),factory.hash)
console.log(JSON.stringify({height,hash,seats,root:r.blockHash,address:expectedFactory,runtime:factory.hash,gasUsed:Number(BigInt(r.gasUsed))}))
