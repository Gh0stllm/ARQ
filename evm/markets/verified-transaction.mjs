// Check the exact signed EVM envelope against the pinned mainnet committee.
import assert from 'node:assert/strict'
import {Transaction,getAddress} from 'ethers'
import {certify,fetchCertificate} from '../wallet/certificates.mjs'
import {chain} from '../epoch-certificate.mjs'
import {activation} from './release.mjs'
export async function rpc(method,params=[]){
 const r=await fetch('https://rpc.arq.fyi/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{'content-type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})})
 assert(r.ok)
 const msg=await r.json()
 assert(!msg.error&&msg.id===1)
 return msg.result
}
export async function verified(hash){
 assert(/^0x[a-f0-9]{64}$/.test(hash),'Provide a confirmed EVM transaction hash')
assert.equal(await rpc('eth_chainId'),'0x41525101')
const r=await rpc('eth_getTransactionReceipt',[hash])
assert(r&&r.transactionHash===hash&&r.status==='0x1')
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
assert(tx.hash===hash&&tx.from===getAddress(r.from)&&tx.type===0&&tx.chainId===0x41525101n)
assert(tx.to===(r.to===null?null:getAddress(r.to))&&tx.gasPrice===1000000000n)
assert(BigInt(r.gasUsed)<=tx.gasLimit&&BigInt(r.effectiveGasPrice)===tx.gasPrice)
return {tx,r,seats,height}
}
