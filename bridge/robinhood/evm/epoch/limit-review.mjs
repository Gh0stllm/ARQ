// Read-only. Price a replacement of the deployed escrow. No signer or writes.
// Arguments are whole GH0ST in the order capacity, individual withdrawal, rolling day.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {ethers as e} from 'ethers'
import {deployment} from './mainnet-binding.mjs'
const {box,token,guardian}=deployment
const previous=e.getAddress('0xda369b5a2109441e9d74d9e909c65d0a661ee609')
const unit=10n**18n
const fields=['uint192','uint192','uint192']
const encode=amounts=>e.AbiCoder.defaultAbiCoder().encode(fields,amounts).slice(2)
export function limits(args){
 assert.equal(args.length,3,'Supply capacity, withdrawal and rolling day limits in whole GH0ST')
 const amounts=args.map(text=>{
  assert(typeof text==='string'&&/^[1-9][0-9]{0,25}$/.test(text),'Expected positive whole GH0ST')
  const value=BigInt(text)*unit
  assert(value<2n**192n&&value/1000000000n<2n**128n,'Amount outside ledger range')
  return value
 })
 const [cap,single,day]=amounts
 assert(single<=day&&day<=cap,'Expected withdrawal <= day <= capacity')
 return amounts
}
export function review(a,proposed){
 assert.equal(a.oldTreasury,guardian)
 assert.equal(a.guardian,guardian)
 assert.equal(a.oldToken,token)
 assert.equal(a.token,token)
 assert.equal(a.verifier,deployment.verifier)
 assert.equal(a.oldBalance,a.oldBacking+a.available,'Old accounting mismatch')
 assert(a.available+a.outstanding<=a.oldCap,'Advances exceed pool')
 assert.equal(a.currentBalance,a.backing,'Current accounting mismatch')
 assert(a.used<=a.day&&a.backing<=a.cap)
 assert.deepEqual([a.cap,a.single,a.day],[10n*unit,unit,2n*unit])
 assert(proposed[0]>=a.backing&&proposed[2]>=a.used,'Review outstanding obligations before reducing limits')
 return {withdrawableToOldTreasury:a.available,oldBackingExcluded:a.oldBacking,advancesExcluded:a.outstanding,
  currentBackingToPreserve:a.backing,unspentRollingLimit:a.day-a.used,
  proposedCapacity:proposed[0],proposedWithdrawal:proposed[1],proposedDay:proposed[2]}
}
async function inspect(p,h){
 const query=async (address,definitions)=>{
  const entries=Object.entries(definitions)
  const c=new e.Contract(address,entries.map(([,def])=>{
   const [name,kind='uint256']=def.split(' ')
   return 'function '+name+'() view returns('+kind+')'
  }),p)
  const result={}
  for(let i=0;i<entries.length;i+=4)await Promise.all(entries.slice(i,i+4).map(async ([k,def])=>{
   result[k]=await c[def.split(' ')[0]]({blockTag:h})
  }))
  return result
 }
 const erc=new e.Contract(token,['function balanceOf(address) view returns(uint256)'],p)
 const old=await query(previous,{oldTreasury:'treasury address',oldToken:'TOKEN address',oldCap:'FAST_CAP',oldBacking:'reserve',available:'available',outstanding:'outstanding'})
 const current=await query(box,{guardian:'guardian address',token:'TOKEN address',verifier:'verifier address',cap:'capacity',single:'singleLimit',day:'dayLimit',used:'usedToday',backing:'reserve',paused:'paused bool'})
 const [oldBalance,currentBalance,block]=await Promise.all([erc.balanceOf(previous,{blockTag:h}),erc.balanceOf(box,{blockTag:h}),p.getBlock(h)])
 return {height:h,hash:block.hash,...old,...current,oldBalance,currentBalance}
}
async function main(args){
 const proposed=limits(args)
 const providers=['https://rpc.mainnet.chain.robinhood.com','https://robinhood-rpc.publicnode.com'].map(url=>
  new e.JsonRpcProvider(url,4663,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1}))
 try{
  const heads=await Promise.all(providers.map(async p=>{
   assert.equal(BigInt(await p.send('eth_chainId',[])),4663n)
   return p.getBlockNumber()
  }))
  assert(Math.abs(heads[0]-heads[1])<128,'Providers disagree on head')
  const h=Math.min(...heads)-12
  const [a,b]=await Promise.all(providers.map(p=>inspect(p,h)))
  assert.deepEqual(a,b,'Escrow snapshots disagree')
  const report=review(a,proposed)
  const p=providers[0]
  const [tx,r,price]=await Promise.all([p.getTransaction(deployment.tx),p.getTransactionReceipt(deployment.tx),p.send('eth_gasPrice',[])])
  assert(tx.chainId===4663n&&tx.value===0n&&tx.from===guardian&&tx.to===null&&r.status===1&&r.contractAddress===box)
  assert.equal(e.keccak256(tx.data),deployment.init)
  const suffix=encode([a.cap,a.single,a.day])
  assert(tx.data.endsWith(suffix))
  const data=tx.data.slice(0,-suffix.length)+encode(proposed)
  const gas=await p.estimateGas({from:guardian,data,value:0n})
  console.log(JSON.stringify({height:h,hash:a.hash,paused:a.paused,GH0ST:Object.fromEntries(
   Object.entries(report).map(([k,v])=>[k,e.formatEther(v)])),deploymentOnlyETH:e.formatEther(gas*BigInt(price)),
   reviewOnly:true,requiresNewBinding:true,priorBalancesMigrated:false},null,2))
 }finally{for(const p of providers)p.destroy()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv.slice(2))
