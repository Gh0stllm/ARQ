// Only the local finalized-block reader and authenticated peer collector
// supply jobs. Payer access is serialized by the shared operator service.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {closeSync,fsyncSync,openSync,renameSync,writeFileSync} from 'node:fs'
import {relay} from './relay.mjs'
import {withdrawal,epochId} from './instant.mjs'
import {outbox} from './outbox.mjs'

function publish(directory,name,data){
 const tmp=join(directory,randomUUID()+'.tmp')
 writeFileSync(tmp,JSON.stringify(data),{flag:'wx',flush:true,mode:0o644})
 renameSync(tmp,join(directory,name+'.json'))
 const fd=openSync(directory,'r')
 try{fsyncSync(fd)}finally{closeSync(fd)}
}
export function worker({box,verifier,seats,keys,pin,payer,fromBlock,journal,output}){
 const submit=outbox(journal,payer,box)
 const provider=payer.provider
 const epoch=epochId(pin)
 const operator=payer.address
 async function route(){
  assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
  assert.equal(await verifier.epoch(),epoch)
  assert.equal(await verifier.first(),BigInt(pin.first))
  assert.equal(await box.verifier(),verifier.target)
  assert.equal(await verifier.escrow(),box.target)
  return {box:box.target,verifier:verifier.target,epoch,generation:await box.generation()}
 }
 async function health(height,online){
  const status={escrow:box.target,height,operator,active:false,signers:0}
  try{
   const state=await route()
   assert(Number.isSafeInteger(height)&&height>=pin.first)
   assert.equal(seats.length,12)
   assert.equal(new Set(seats.map(a=>a.toLowerCase())).size,12)
   assert(!seats.includes(operator)&&operator!==await box.guardian())
   assert(online.every(i=>Number.isInteger(i)&&i>=0&&i<12))
   const ids=[...new Set(online)]
   assert(ids.length>=8&&(await Promise.all(ids.map(i=>verifier.member(seats[i])))).every(Boolean))
   assert(!(await box.paused()))
   Object.assign(status,{active:true,generation:String(state.generation),signers:ids.length})
  }finally{publish(output,'status',{...status,at:Date.now()})}
 }
 async function process({archive,commit,expiry,signatures}){
  const state=await route()
  const now=(await provider.getBlock('latest')).timestamp
  // Reconstruct the request even for an expired job so a mined payment
  // can still be recovered. Do not broadcast stale signatures.
  assert(Number.isSafeInteger(expiry)&&expiry>0&&expiry<=now+300)
  const request=withdrawal(archive,keys,pin,commit,state,expiry,Math.min(now,expiry-1))
  if(expiry<=now)assert(await box.consumed(request.value.burnId),'refresh approvals')
  const result=await relay({box,verifier,seats,request,signatures,fromBlock,submit})
  publish(output,result.burn,result)
  return result
 }
 return {process,health}
}
