// Only accept the output of withdrawal() over a locally finalized block.
// The payer is separate from both the bridge committee and guardian.
import {ethers as e} from 'ethers'
import assert from 'node:assert/strict'
import {aggregate} from './instant.mjs'

const transfer=new e.Interface(['event Transfer(address indexed from,address indexed to,uint256 value)'])
const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const same=(a,b)=>e.getAddress(a)===e.getAddress(b)
export function delivery(box,receipt,v){
  assert(receipt?.status===1 && same(receipt.to,box.target),'failed release')
  const events=receipt.logs.filter(l=>same(l.address,box.target)).map(l=>box.interface.parseLog(l))
    .filter(l=>l?.name==='Released'&&l.args.burnId===v.burnId)
  assert.equal(events.length,1,'release count')
  const r=events[0].args
  assert(same(r.recipient,v.recipient)&&r.units===v.units&&r.tokenAmount===v.units*1000000000n,'release mismatch')
  const transfers=receipt.logs.filter(l=>same(l.address,token)).map(l=>transfer.parseLog(l))
    .filter(l=>l?.name==='Transfer'&&same(l.args.from,box.target)&&same(l.args.to,v.recipient)&&l.args.value===r.tokenAmount)
  assert.equal(transfers.length,1,'missing exact transfer')
  return {escrow:box.target,burn:v.burnId.slice(2),recipient:v.recipient,units:String(v.units),hash:receipt.hash,block:receipt.blockNumber}
}

export async function relay({box,verifier,seats,request,signatures,fromBlock,submit}){
  const {domain,value:v}=request
  const provider=box.runner.provider
  assert.equal((await provider.getNetwork()).chainId,4663n)
  assert.equal(domain.chainId,4663)
  assert(same(box.target,v.box)&&same(verifier.target,domain.verifyingContract)&&same(await box.verifier(),verifier.target))
  assert(same(token,v.token)&&same(await box.TOKEN(),token)&&await box.ARQ()===v.arq)
  assert(await verifier.epoch()===v.epoch&&await verifier.first()>4n)
  assert(v.units>0n&&v.units<=(same(v.box,'0x832702ba2a6f584dd1fbb8c6659b766fb192a348')?10000000000000n:1000000000n),'amount')
  const confirmed=async receipt=>{
    const out=delivery(box,receipt,v)
    const block=await provider.getBlock(receipt.blockNumber)
    assert(block?.hash===receipt.blockHash && await box.consumed(v.burnId),'unconfirmed payout')
    return out
  }
  if(await box.consumed(v.burnId)){
    assert(Number.isSafeInteger(fromBlock)&&fromBlock>=0)
    const logs=await box.queryFilter(box.filters.Released(v.burnId),fromBlock)
    assert.equal(logs.length,1,'cannot reconcile payout')
    return confirmed(await logs[0].getTransactionReceipt())
  }
  assert(!(await box.paused())&&await box.generation()===v.generation,'inactive route')
  const proof=aggregate(request,seats,signatures)
  await box.release.staticCall(proof)
  const tx=await box.release.populateTransaction(proof)
  const receipt=await submit(tx,v.burnId)
  return confirmed(receipt)
}
