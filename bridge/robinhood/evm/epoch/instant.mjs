// A signer derives the withdrawal from its own finalized archive. No RPC, keys
// or signing endpoint here. The route, activation and committed root must be local.
import {ethers as e} from 'ethers'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyEpochBlock,chain} from '../../../../evm/epoch-certificate.mjs'

const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const coder=e.AbiCoder.defaultAbiCoder()
const fields=['uint64 height','bytes32 root','bytes32 burnId','address recipient','uint128 units','uint64 expiry']
const types={Withdrawal:['bytes32 arq','address box','address token','bytes32 epoch','uint64 generation',...fields]
  .map(s=>{const [type,name]=s.split(' ');return {type,name}})}

export function epochId(pin){
  return e.keccak256(coder.encode(['bytes32','bytes32','bytes32','uint64','bytes32'],
    ['0x'+chain,'0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent]))
}

export function withdrawal(archive,keys,pin,commit,route,expiry,now){
  const {height,root,parent}=commit
  assert(height>=pin.first && epochId(pin)===route.epoch,'wrong epoch')
  assert(Number.isSafeInteger(now)&&Number.isSafeInteger(expiry)&&expiry>now&&expiry<=now+300,'expiry')
  const data=Buffer.from(archive)
  assert(data.length<=41+3481+12*(3312+34622),'oversize')
  const verified=verifyEpochBlock(data,height,keys,pin)
  assert.equal(verified.root,root,'different finalized state')
  assert.equal(verified.parent,parent,'different finalized parent')
  const wire=verified.body
  assert.equal(wire.length,3481)
  // Require eight of the same seats on both votes, as in the pilot verifier.
  const n=data[39+wire.length], start=40+wire.length+n*3312
  const precommits=new Set()
  for(let i=0;i<n;i++)precommits.add(data.readUInt16LE(40+wire.length+i*3312))
  let paired=0
  for(let i=0;i<data[start];i++)if(precommits.has(data[start+203+i*34622]))paired++
  assert(paired>=8,'unpaired votes')
  assert(wire.readUInt16LE(0)===1 && wire.subarray(2,34).toString('hex')===chain &&
    wire[114]===10 && wire[171]===1,'wrong envelope')
  const box=e.getAddress(e.hexlify(wire.subarray(115,135)))
  assert(box===e.getAddress(route.box) && box!==e.ZeroAddress,'wrong lockbox')
  const recipient=e.getAddress(e.hexlify(wire.subarray(135,155)))
  assert(recipient!==e.ZeroAddress && recipient!==box,'invalid beneficiary')
  if(wire.subarray(34,46).toString('hex')===Buffer.from('ARQ-EVM-0001').toString('hex')){
    assert(wire.subarray(46,66).equals(wire.subarray(135,155)),'return address mismatch')
  }
  const units=wire.readBigUInt64LE(155)+(wire.readBigUInt64LE(163)<<64n)
  assert(units>0n,'zero payout')
  const burnId='0x'+createHash('sha3-256').update(wire).digest('hex')
  const domain={name:'GH0ST instant',version:'1',chainId:4663,verifyingContract:e.getAddress(route.verifier)}
  const value={arq:'0x'+chain,box,token,epoch:route.epoch,generation:route.generation,
    height,root:'0x'+root,burnId,recipient,units,expiry}
  return {domain,types,value}
}

// Anyone can aggregate. Invalid, duplicate and unknown signatures fail closed.
export function aggregate(request,seats,signatures){
  const {domain,types,value}=request
  const allowed=new Set(seats.map(k=>e.getAddress(k)))
  assert(seats.length===12 && allowed.size===12 && !allowed.has(e.ZeroAddress),'seat list')
  const approvals=new Map()
  for(const sig of signatures){
    assert(e.dataLength(sig)===65,'signature width')
    const key=e.verifyTypedData(domain,types,value,sig)
    assert(allowed.has(key)&&!approvals.has(key),'unknown or duplicate signer')
    approvals.set(key,sig)
  }
  assert(approvals.size>=8,'below quorum')
  const sorted=[...approvals.keys()].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1)
  const claim=coder.encode(fields,fields.map(s=>value[s.split(' ')[1]]))
  return e.concat([claim,...sorted.slice(0,8).map(k=>approvals.get(k))])
}

export function rosterCommitment(pin){
  return e.keccak256(coder.encode(['bytes32','bytes32','bytes32'],['0x'+chain,'0x'+pin.committee,'0x'+pin.roster]))
}

// Construct only after independently validating the signed handover. This
// helper cannot decide the canonical activation height or sign on behalf of a seat.
export function handover(pin,box,verifier){
  assert(Number.isSafeInteger(pin.first)&&pin.first>4&&/^[a-f0-9]{64}$/.test(pin.parent)&&!/^0+$/.test(pin.parent))
  const domain={name:'GH0ST instant',version:'1',chainId:4663,verifyingContract:e.getAddress(verifier)}
  const types={Handover:['address box','bytes32 roster','uint64 first','bytes32 parent','bytes32 epoch']
    .map(s=>{const [type,name]=s.split(' ');return {type,name}})}
  return {domain,types,value:{box:e.getAddress(box),roster:rosterCommitment(pin),first:pin.first,
    parent:'0x'+pin.parent,epoch:epochId(pin)}}
}
