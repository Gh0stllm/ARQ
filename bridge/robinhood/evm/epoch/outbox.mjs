// Use one private directory per payer and chain, and one nonce writer shared
// by all routes. Only a verified relay() job may reach this adapter.
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {openSync,closeSync,fsyncSync,writeFileSync,readFileSync,linkSync,unlinkSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

function persist(dir,path,bytes){
 const tmp=join(dir,randomUUID())
 const fd=openSync(tmp,'wx',0o600)
 try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
 // A racing process must reload the winner. Never replace a signed record.
 try{linkSync(tmp,path)}finally{unlinkSync(tmp)}
 const folder=openSync(dir,'r')
 try{fsyncSync(folder)}finally{closeSync(folder)}
}
export function outbox(dir,payer,box,ceiling=10000000000000n){
 assert(typeof ceiling==='bigint'&&ceiling>0n)
 const stat=statSync(dir)
 assert(stat.isDirectory()&&stat.uid===process.getuid()&&(stat.mode&0o077)===0,'private journal required')
 const rpc=payer.provider
 async function submit(tx,burn){
  assert(e.isHexString(burn,32)&&tx.to===box.target&&!tx.value)
  const [proof]=box.interface.decodeFunctionData('release',tx.data)
  assert(e.dataLength(proof)===712&&e.dataSlice(proof,64,96)===burn,'wrong burn')
  assert.equal(box.interface.encodeFunctionData('release',[proof]),tx.data)
  assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
  const file=join(dir,burn+'.signed')
  let raw
  try{raw=readFileSync(file,'utf8')}
  catch(err){
   if(err.code!=='ENOENT')throw err
   const address=await payer.getAddress()
   const [nonce,pending]=await Promise.all(['latest','pending'].map(t=>rpc.getTransactionCount(address,t)))
   assert.equal(nonce,pending,'operator transaction pending')
   const pricing=tx.type===0?{type:0,gasPrice:tx.gasPrice,gasLimit:tx.gasLimit}:{}
   const req=await payer.populateTransaction({...pricing,to:box.target,data:tx.data,value:0n,chainId:4663n,nonce})
   assert(req.gasLimit>0n && req.gasLimit*(req.maxFeePerGas??req.gasPrice)<=ceiling,'gas ceiling')
   raw=await payer.signTransaction(req)
   persist(dir,file,raw)
  }
  const signed=e.Transaction.from(raw)
  assert(signed.chainId===4663n&&signed.to===box.target&&signed.value===0n&&signed.from===await payer.getAddress())
  assert(signed.gasLimit>0n&&signed.gasLimit*(signed.maxFeePerGas??signed.gasPrice)<=ceiling,'signed ceiling')
  const [saved]=box.interface.decodeFunctionData('release',signed.data)
  assert(e.dataLength(saved)===712&&e.dataSlice(saved,64,96)===burn,'journal burn mismatch')
  const mined=await rpc.getTransactionReceipt(signed.hash)
  if(mined){assert.equal(mined.status,1,'reverted payout needs reconciliation');return mined}
  assert.equal(signed.data,tx.data,'prior signed payout unresolved')
  const existing=await rpc.getTransaction(signed.hash)
  const response=existing||await rpc.broadcastTransaction(raw)
  assert.equal(response.hash,signed.hash)
  return response.wait(1,90000)
 }
 let queue=Promise.resolve()
 return (tx,burn)=>{
  const task=queue.then(()=>submit(tx,burn))
  queue=task.catch(()=>{})
  return task
 }
}
