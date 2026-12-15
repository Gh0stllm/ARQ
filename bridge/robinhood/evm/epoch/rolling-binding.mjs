// Reuse the independently checked mainnet boundary. Signatures for the
// previous verifier are invalid under the replacement's typed-data domain.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ethers as e} from 'ethers'
import {mainnetBoundary,deployment} from './mainnet-binding.mjs'
import {bindingRequest,packBinding} from './boundary.mjs'
import {handover} from './instant.mjs'
const release=JSON.parse(readFileSync(new URL('./rolling-deployed.json',import.meta.url)))
export function replacement(last,first){
 const {boundary}=mainnetBoundary(last,first)
 const {pin}=bindingRequest(boundary)
 const {escrow,verifier}=release
 assert.equal(escrow,e.getCreateAddress({from:deployment.guardian,nonce:6690}))
 assert.equal(verifier,e.getCreateAddress({from:escrow,nonce:1}))
 const request=handover(pin,escrow,verifier)
 const {domain,types,value}=request
 const digest=e.TypedDataEncoder.hash(domain,types,value)
 return {request,digest,pin}
}
export async function quote(p,checked,members,signatures){
 const {pin,request}=checked
 const proof=packBinding(request,members,signatures)
 const {guardian,token}=deployment
 const {escrow,verifier,hash,init,runtime}=release
 assert.equal(BigInt(await p.send('eth_chainId',[])),4663n)
 const head=await p.getBlock('latest'),blockTag=head.number
 const receipt=await p.getTransactionReceipt(hash),tx=await p.getTransaction(hash)
 assert(receipt.status===1&&receipt.contractAddress===escrow&&tx.from===guardian&&tx.value===0n&&tx.to===null&&tx.chainId===4663n)
 assert(receipt.blockHash===(await p.getBlock(receipt.blockNumber)).hash&&blockTag>=receipt.blockNumber+10)
 assert.equal(e.keccak256(tx.data),init)
 assert.equal(e.keccak256(await p.getCode(escrow,blockTag)),runtime)
 const u=10n**18n
 for(const [address,values] of [
  [escrow,{guardian,verifier,previous:deployment.box,TOKEN:token,paused:true,generation:1n,reserve:0n,depositNonce:0n,capacity:8000000n*u,dayLimit:100000n*u,walletDayLimit:100000n*u,singleLimit:10000n*u}],
  [verifier,{escrow,first:0n,epoch:e.ZeroHash,rosterCommitment:request.value.roster}]]){
  for(const [k,v] of Object.entries(values)){
   const type=typeof v==='boolean'?'bool':typeof v==='bigint'?'uint256':v.length===42?'address':'bytes32'
   const contract=new e.Contract(address,['function '+k+'() view returns('+type+')'],p)
   assert.equal(await contract[k]({blockTag}),v,k)
  }
 }
 const c=new e.Contract(verifier,['function member(address) view returns(bool)','function bind(bytes32,bytes32,uint64,bytes32,bytes)'],p)
 for(const a of members)assert.equal(await c.member(a,{blockTag}),true)
 assert.equal(await new e.Contract(token,['function balanceOf(address) view returns(uint256)'],p).balanceOf(escrow,{blockTag}),0n)
 const data=c.interface.encodeFunctionData('bind',['0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent,proof])
 const call={from:guardian,to:verifier,value:'0x0',data}
 assert.equal(await p.call({...call,blockTag}),'0x')
 const gas=await p.estimateGas(call),price=BigInt(await p.send('eth_gasPrice',[]))
 const limit=(gas*115n+99n)/100n,rate=(price*110n+99n)/100n
 const nonce=await p.getTransactionCount(guardian,'latest')
 assert.equal(nonce,await p.getTransactionCount(guardian,'pending'))
 assert(limit*rate<=5500000000000n&&price>0n&&await p.getBalance(guardian)>=10000000000000n)
 assert.equal((await p.getBlock(blockTag)).hash,head.hash)
 return {blockTag,nonce,estimatedWei:String(gas*price),requestedMaxWei:String(limit*rate),capWei:'10000000000000',
  transaction:{...call,chainId:'0x1237',gas:e.toQuantity(limit),maxFeePerGas:e.toQuantity(rate),maxPriorityFeePerGas:'0x0'}}
}
