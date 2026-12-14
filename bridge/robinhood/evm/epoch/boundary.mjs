// The file comes from the local validator's verified state transition.
// No URL, signature requests, private keys or broadcast capability.
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {verifyBoundary} from '../../../../evm/epoch-handoff.mjs'
import {chain,original} from '../../../../evm/epoch-certificate.mjs'
import {handover} from './instant.mjs'

const box='0x06749a7162b0de81ff6d28466b6f58428778a01a'
const verifier='0xbf4ab519b1ad966305100921c4b2fc5e72b0dae9'
const entry=1+3309+4627+29792
const prefix=12*(1953+2656)
export function decodeHandoff(bundle){
  assert(bundle instanceof Uint8Array && bundle.length>=prefix+2 &&
    bundle.length<=prefix+2+16*entry,'handoff size')
  const raw=Buffer.from(bundle)
  const newKeys={legacy:raw.subarray(0,12*1953),category:raw.subarray(12*1953,prefix)}
  const releases=raw[prefix],accepts=raw[prefix+1]
  assert(releases>=3&&releases<=4&&accepts>=8&&accepts<=12&&
    raw.length===prefix+2+(releases+accepts)*entry,'handoff framing')
  let pos=prefix+2
  function read(n,limit){
    const seen=new Set()
    return Array.from({length:n},()=>{
      const seat=raw[pos]
      assert(seat<limit&&!seen.has(seat),'invalid seat')
      seen.add(seat)
      const signature=raw.subarray(pos+1,pos+entry)
      pos+=entry
      return {seat,signature}
    })
  }
  return {newKeys,release:read(releases,4),accept:read(accepts,12)}
}

// Each host must independently replay the boundary with the Rust validator.
// The trusted tip and first commit are local, never fields in a relayer job.
export function bindingRequest({tip,commit,bundle,oldKeys,lastBlock,firstBlock}){
  const pin={chain,first:tip.height+1,parent:tip.root,seats:12,quorum:8,
    beforeCommittee:original.committee,beforeRoster:original.roster,
    committee:'ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101',
    roster:'8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'}
  const checked=verifyBoundary({pin,tip,oldKeys,lastBlock,firstBlock,...decodeHandoff(bundle)})
  assert(commit.chain===chain&&commit.height===checked.height&&commit.root===checked.root&&
         commit.parent===checked.parent&&commit.parent===tip.root,'first commit mismatch')
  return {pin,request:handover(pin,box,verifier)}
}

export function packBinding(request,seats,signatures){
  assert(Array.isArray(seats)&&seats.length===12&&Array.isArray(signatures)&&
    signatures.length>=8&&signatures.length<=12,'invalid quorum')
  const allowed=new Set(seats.map(a=>e.getAddress(a)))
  assert(allowed.size===12&&!allowed.has(e.ZeroAddress),'bad signer list')
  const signed=new Map()
  for(const sig of signatures){
    assert(e.isHexString(sig,65),'signature size')
    const signer=e.verifyTypedData(request.domain,request.types,request.value,sig)
    assert(allowed.has(signer)&&!signed.has(signer),'unknown or duplicate signer')
    signed.set(signer,sig)
  }
  const ordered=[...signed.keys()].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1)
  return e.concat(ordered.slice(0,8).map(a=>signed.get(a)))
}

// Return only the unsigned bind call for a guardian review. Binding leaves
// deposits paused. Opening deposits is deliberately a separate transaction.
export function guardianCall(boundary,seats,signatures){
  const {pin,request}=bindingRequest(boundary)
  const proof=packBinding(request,seats,signatures)
  const abi=new e.Interface(['function bind(bytes32,bytes32,uint64,bytes32,bytes)'])
  return {chainId:4663,to:e.getAddress(verifier),value:0n,
    data:abi.encodeFunctionData('bind',['0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent,proof])}
}
