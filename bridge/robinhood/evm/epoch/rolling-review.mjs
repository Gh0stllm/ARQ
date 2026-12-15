// Creates a paused deployment for review. No signing provider or broadcast.
import {ethers as e} from 'ethers'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {compileRolling,source} from './rolling-build.mjs'
import {deployment as old} from './mainnet-binding.mjs'
import {rosterCommitment,epochId} from './instant.mjs'
const pin=JSON.parse(readFileSync(new URL('../../../../ops/failover/mainnet-release.json',import.meta.url)))
const guardian=old.guardian,cap=e.parseEther('0.00009')
const api=['https://rpc.mainnet.chain.robinhood.com','https://robinhood-rpc.publicnode.com']
const providers=api.map(url=>new e.JsonRpcProvider(url,4663,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1}))
const encode=e.AbiCoder.defaultAbiCoder()
const q=e.toQuantity
try{
 const compiled=compileRolling(),artifact=compiled[source].Gh0stRollingLockbox
 const heads=await Promise.all(providers.map(async p=>{
  assert.equal(BigInt(await p.send('eth_chainId',[])),4663n)
  return p.getBlockNumber()
 }))
 const h=Math.min(...heads)-12
 assert(Math.abs(heads[0]-heads[1])<128)
 const snapshots=await Promise.all(providers.map(async p=>{
  const current=new e.Contract(old.box,compiled['Gh0stInstantLockbox.sol'].Gh0stInstantLockbox.abi,p)
  const members=new e.Contract(old.verifier,compiled['Gh0stInstantLockbox.sol'].Gh0stAttestations.abi,p)
  const [tx,r,block]=await Promise.all([p.getTransaction(old.tx),p.getTransactionReceipt(old.tx),p.getBlock(h)])
  assert(tx.chainId===4663n&&tx.value===0n&&!tx.to&&tx.from===guardian&&e.keccak256(tx.data)===old.init)
  assert(r.status===1&&r.contractAddress===old.box&&r.blockHash===(await p.getBlock(r.blockNumber)).hash)
  const [seats,commitment,start,guard]=encode.decode(['address[12]','bytes32','uint64','address','uint192','uint192','uint192'],'0x'+tx.data.slice(-18*64))
  assert(start===0n&&guard===guardian&&commitment===rosterCommitment(pin)&&new Set(seats).size===12)
  const opts={blockTag:h}
  assert.equal(await current.verifier(opts),old.verifier)
  assert.equal(await current.guardian(opts),guardian)
  assert.equal(await current.TOKEN(opts),old.token)
  assert.equal(await members.epoch(opts),epochId(pin))
  assert.equal(await members.first(opts),79125n)
  const [nonce,pending]=await Promise.all([p.getTransactionCount(guardian,'latest'),p.getTransactionCount(guardian,'pending')])
  assert.equal(nonce,pending)
  const box=e.getCreateAddress({from:guardian,nonce})
  assert.equal(await p.getCode(box),'0x')
  assert.equal(await p.getCode(guardian),'0x')
  return {blockHash:block.hash,nonce,box,commitment,members:Array.from(seats)}
 }))
 assert.deepEqual(snapshots[0],snapshots[1])
 const {members,commitment,box,nonce}=snapshots[0]
 const verifier=e.getCreateAddress({from:box,nonce:1})
 const {data}=await new e.ContractFactory(artifact.abi,artifact.evm.bytecode.object).getDeployTransaction(old.box,members,commitment)
 const call={from:guardian,value:'0x0',data,nonce:q(nonce)}
 const [rpc,peer]=providers
 const [estimate,price,balance,code,second]=await Promise.all([rpc.estimateGas(call),rpc.send('eth_gasPrice',[]),rpc.getBalance(guardian),rpc.call(call),peer.call(call)])
 assert.equal(code,second)
 assert(code.length>2000&&code.toLowerCase().includes(verifier.slice(2).toLowerCase()))
 const gas=(estimate*115n+99n)/100n,rate=(BigInt(price)*112n+99n)/100n
 assert(gas*rate<=cap&&balance>=gas*rate)
 const tx={...call,chainId:'0x1237',gas:q(gas),maxFeePerGas:q(rate),maxPriorityFeePerGas:'0x0',type:'0x2'}
 const summary={stage:'rolling-paused',block:h,nonce,box,verifier,previous:old.box,guardian,commitment,
  initHash:e.keccak256(data),runtimeHash:e.keccak256(code),estimatedWei:String(estimate*BigInt(price)),requestedMaxWei:String(gas*rate),hardMaxWei:String(cap)}
 console.log(summary)
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({...summary,members,runtime:code,transaction:tx}),{mode:0o600,flag:'wx'})
}finally{for(const p of providers)p.destroy()}
