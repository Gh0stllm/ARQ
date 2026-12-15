import {ml_dsa65 as ml} from '@noble/post-quantum/ml-dsa.js'
import {sha3_256} from '@noble/hashes/sha3.js'
import {getBytes,hexlify,getAddress,toUtf8Bytes,toQuantity,concat,toBeArray} from 'ethers'
import {instantBox,chain,burnFee,scale,check,cutover,publicBridge,evmAlias,box as oldBox} from '../../bridge/web/route.js'

export const gateway=getAddress('0x41525101000000000000000000000000000000fc')
export const gas=136968n,totalFee=gas+burnFee
const cat=(...parts)=>getBytes(concat(parts))
const le=(n,size=8)=>{
 const b=toBeArray(n)
 check(b.length<=size,'Integer overflow')
 return cat(b.reverse(),new Uint8Array(size-b.length))
}
export function makeReturn(addr,nonce,units,release=cutover){
 return encodeReturn(addr,nonce,units,publicBridge(release).box)
}

// Only for replaying historical ledger tests. Never used by the public bridge.
export function legacyFixture(addr,nonce,units){
 return encodeReturn(addr,nonce,units,oldBox)
}

function encodeReturn(addr,nonce,units,box){
 if(box===instantBox){
  evmAlias(addr)
  check(units<=10000000000000n,'Maximum withdrawal is 10,000 GH0ST.')
 }
 const owner=getBytes(getAddress(addr)),context=toUtf8Bytes('ARQ_TX_V1')
 check(units>0n&&units+burnFee<2n**128n,'Invalid amount')
 const body=cat(le(1,2),'0x'+chain,toUtf8Bytes('ARQ-EVM-0001'),owner,le(nonce),le(0),
  le(2n**64n-1n),le(burnFee),le(1,16),le(10,1),box,owner,le(units,16))
 const {publicKey,secretKey}=ml.keygen()
 try{
  const msg=cat(context,body)
  const sig=ml.sign(msg,secretKey,{context})
  check(ml.verify(sig,msg,publicKey,{context}),'Burn signature failed')
  const wire=cat(body,le(1,1),sig)
  const data=toUtf8Bytes('ARQ1'+btoa(String.fromCharCode(...cat(publicKey,wire))))
  check(wire.length===3481&&data.length===7248)
  return {wire,burn:hexlify(sha3_256(wire)).slice(2),tx:{to:gateway,gas:toQuantity(gas),
   gasPrice:toQuantity(scale),value:toQuantity((units+burnFee)*scale),data:hexlify(data)}}
 }finally{secretKey.fill(0)}
}
