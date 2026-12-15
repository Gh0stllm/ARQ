import {Wallet,Transaction,concat,getBytes,hexlify,computeAddress,keccak256} from 'ethers'
import {ml_dsa87 as ml} from '@noble/post-quantum/ml-dsa.js'
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js'
import {sha3_256} from '@noble/hashes/sha3.js'
import {chain} from '../../epoch-certificate.mjs'
const ctx=new TextEncoder().encode('ARQ_EVM_APPROVAL_V1')
export const reg='0x41525101000000000000000000000000000000fd'
export function check(test,msg){if(!test)throw Error(msg)}
export function address(seed){
 check(seed?.length===160,'Invalid recovery material.')
 return computeAddress(hexlify(seed.subarray(0,32)))
}
export async function keys(seed,fn){
 const a=ml.keygen(seed.slice(32,64)),b=slh.keygen(seed.slice(64,160))
 try{
  const data=concat([a.publicKey,b.publicKey])
  return await fn({account:address(seed),data,commitment:keccak256(data),sign:async transaction=>{
   check(transaction.type===0&&transaction.chainId===0x41525101&&transaction.gasPrice===1000000000n&&
     transaction.gasLimit>0n&&transaction.gasLimit<=2000000n&&transaction.value%1000000000n===0n,'Wrong network or gas terms.')
   if(transaction.to===reg)check(transaction.data===data&&transaction.value===0n,'Enrollment mismatch.')
   const raw=await new Wallet(hexlify(seed.subarray(0,32))).signTransaction(transaction)
   const tx=Transaction.from(raw)
   check(tx.from===address(seed),'Signer mismatch.')
   const digest=sha3_256(getBytes(concat([ctx,'0x'+chain,tx.from,tx.hash])))
   const first=ml.sign(digest,a.secretKey,{context:ctx}),second=slh.sign(digest,b.secretKey,{context:ctx})
   check(ml.verify(first,digest,a.publicKey,{context:ctx})&&slh.verify(second,digest,b.publicKey,{context:ctx}),'Local signature verification failed.')
   const proof=concat([first,second]),body=getBytes(raw),size=new Uint8Array(4)
   new DataView(size.buffer).setUint32(0,body.length,true)
   return {raw,proof,hash:tx.hash,bodyHash:hexlify(sha3_256(getBytes(concat([new TextEncoder().encode('ARQ_EVM_LIVE_V1'),size,body,proof]))))}
  }})
 }finally{a.secretKey.fill(0);b.secretKey.fill(0)}
}
