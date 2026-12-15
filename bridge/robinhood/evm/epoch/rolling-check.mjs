// Verify a guardian-approved deployment against two independent RPC views.
import {ethers as e} from 'ethers'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {deployment} from './mainnet-binding.mjs'
import {compileRolling,source} from './rolling-build.mjs'
import {rosterCommitment} from './instant.mjs'
const pin=JSON.parse(readFileSync(new URL('../../../../ops/failover/mainnet-release.json',import.meta.url)))
const q=JSON.parse(readFileSync(process.argv[2]))
const api=['https://rpc.mainnet.chain.robinhood.com','https://robinhood-rpc.publicnode.com']
const providers=api.map(url=>new e.JsonRpcProvider(url,4663,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1}))
const [p,s]=providers
try{
 const heads=await Promise.all(providers.map(async rpc=>{
  assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
  return rpc.getBlockNumber()
 }))
 const head=Math.min(...heads),at=head-10
 assert.equal(q.guardian,deployment.guardian)
 assert.equal(q.previous,deployment.box)
 assert.equal(q.box,e.getCreateAddress({from:q.guardian,nonce:q.nonce}))
 assert.equal(q.verifier,e.getCreateAddress({from:q.box,nonce:1}))
 assert.equal(q.commitment,rosterCommitment(pin))
 const codes=await Promise.all(providers.map(rpc=>rpc.getCode(q.box,at)))
 console.log('checking',q.box,at,codes.map(x=>x.length))
 assert(codes.every(code=>e.keccak256(code)===q.runtimeHash),'No matching confirmed deployment at this height')
 let l=q.block,r=at
 while(l+1<r){
  const m=Math.floor((l+r)/2)
  if(await p.getTransactionCount(q.guardian,m)>q.nonce)r=m
  else l=m
 }
 const b=await p.send('eth_getBlockByNumber',[e.toQuantity(r),true])
 const tx=b.transactions.find(t=>t.from.toLowerCase()===q.guardian.toLowerCase()&&BigInt(t.nonce)===BigInt(q.nonce))
 assert(tx&&tx.to===null&&BigInt(tx.value)===0n&&tx.input===q.transaction.data&&e.keccak256(tx.input)===q.initHash)
 const max=BigInt(tx.gas)*BigInt(tx.maxFeePerGas??tx.gasPrice)
 console.log('creation',tx.hash,r,'max',e.formatEther(max))
 const exceeded=max>90000000000000n
 if(exceeded)console.error("WARNING signed maximum exceeded the 0.00009 ETH review cap. Reconcile the actual charge before further transactions.")
 const compiled=compileRolling()
 const code=compiled[source].Gh0stRollingLockbox
 const {data}=await new e.ContractFactory(code.abi,code.evm.bytecode.object).getDeployTransaction(deployment.box,q.members,q.commitment)
 assert.equal(data,tx.input)
 const details=await Promise.all(providers.map(async rpc=>{
  const receipt=await rpc.getTransactionReceipt(tx.hash)
  assert(receipt.status===1&&receipt.contractAddress===q.box&&receipt.blockHash===b.hash&&receipt.blockHash===(await rpc.getBlock(r)).hash)
  const u=10n**18n
  const escrow=new e.Contract(q.box,code.abi,rpc)
  const v=new e.Contract(q.verifier,compiled['Gh0stInstantLockbox.sol'].Gh0stAttestations.abi,rpc)
  const opts={blockTag:rpc===p?at:"latest"}
  for(const [c,map] of [[escrow,{guardian:q.guardian,previous:deployment.box,TOKEN:deployment.token,verifier:q.verifier,
    paused:true,generation:1n,reserve:0n,depositNonce:0n,capacity:8000000n*u,singleLimit:10000n*u,dayLimit:100000n*u,walletDayLimit:100000n*u}],
    [v,{escrow:q.box,first:0n,rosterCommitment:q.commitment,epoch:e.ZeroHash}]]){
   const list=Object.entries(map)
   for(let i=0;i<list.length;i+=4)await Promise.all(list.slice(i,i+4).map(async ([k,value])=>assert.equal(await c[k](opts),value,k)))
  }
  assert.equal(new Set(q.members).size,12)
  for(let i=0;i<12;i+=4)assert((await Promise.all(q.members.slice(i,i+4).map(a=>v.member(a,opts)))).every(Boolean))
  assert.equal(await new e.Contract(deployment.token,['function balanceOf(address) view returns(uint256)'],rpc).balanceOf(q.box,opts),0n)
  if(rpc===s)assert.equal(await escrow.generation(),1n)
  return {hash:tx.hash,block:r,confirmedAt:at,escrow:q.box,verifier:q.verifier,init:q.initHash,runtime:q.runtimeHash,
    gasWei:String(receipt.fee),signedMaxWei:String(max),reviewCapWei:"90000000000000",signedMaximumExceeded:exceeded,paused:true,members:12,depositNonce:0,reserve:'0',first:0}
 }))
 assert.deepEqual(...details)
 if(exceeded)process.exitCode=2
 console.log(details[0])
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(details[0],null,2)+'\n',{flag:'wx'})
}finally{for(const rpc of providers)rpc.destroy()}
