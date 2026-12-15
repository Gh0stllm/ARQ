// No RPC-supplied transaction fields or digest may enter this signer.
import {ethers as e} from 'ethers'
import {createHash,createPrivateKey,createPublicKey} from 'node:crypto'
import assert from 'node:assert/strict'
import {readFileSync as read,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {epochId,withdrawal} from './instant.mjs'
import {verifyEpochBlock} from '../../../../evm/epoch-certificate.mjs'
import {decodeHandoff} from './boundary.mjs'

export const box=e.getAddress('0x832702ba2a6f584dd1fbb8c6659b766fb192a348')
export const verifier=e.getAddress('0x5c752de7693d448239cbd4c164872efe00dd7fa4')
export const token=e.getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
export const epoch='0xa7511138cc2c2fd969408546a3271d9d5928961f42bc75b0433dd17f7c0fdf15'
export const operator=e.getAddress('0xe1a3547af30e35444cab740d54eb289de24c2f39')
export const guardian=e.getAddress('0x8d6b11cfdf079e27c17e05cb7ea81235887691c6')
export const unit=10n**18n
export function loadPins(dir){
 const pin=JSON.parse(read(join(dir,'mainnet-release.json')))
 const handoff=read(join(dir,'transition.bin'))
 assert.equal(createHash('sha256').update(handoff).digest('hex'),'9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31')
 assert.equal(epochId(pin),epoch)
 const seats=JSON.parse(read(join(dir,'members.json'))).map(x=>e.getAddress(x))
 assert.equal(seats.length,12)
 assert.equal(new Set(seats).size,12)
 assert(!seats.includes(operator)&&!seats.includes(guardian)&&!seats.includes(e.ZeroAddress))
 return {pin,keys:decodeHandoff(handoff).newKeys,seats}
}

export function localBurn(data,commit,context,generation,expiry,now){
 assert(Number.isSafeInteger(commit.height)&&commit.height>=90412 && generation>=2n)
 const req=withdrawal(data,context.keys,context.pin,commit,{box,verifier,epoch,generation},expiry,now)
 const v=req.value
 assert.equal(commit.tx,v.burnId.slice(2))
 assert.equal(commit.success,'true')
 assert(v.units<=10000000000000n)
 const gas=data.readBigUInt64LE(40+3481+3312*data[39+3481]+1+193)
 assert.equal(BigInt(commit.gas),gas)
 return req
}

export function signerAddress(path){
 const stat=lstatSync(path)
 assert(stat.isFile()&&stat.uid===0&&(stat.mode&0o077)===0&&stat.nlink===1)
 const pem=read(path)
 try{
  const key=createPrivateKey(pem)
  assert.equal(key.asymmetricKeyDetails.namedCurve,'secp256k1')
  const {x,y}=createPublicKey(key).export({format:'jwk'})
  return e.computeAddress(e.concat(['0x04',Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]))
 }finally{pem.fill(0)}
}

export function signLocal(req,seat,path,seats){
 assert(Number.isInteger(seat)&&seat>=0&&seat<12)
 const stat=lstatSync(path)
 assert(stat.isFile()&&stat.uid===0&&(stat.mode&0o077)===0&&stat.nlink===1)
 const pem=read(path)
 try{
  const key=createPrivateKey(pem)
  assert.equal(key.asymmetricKeyDetails.namedCurve,'secp256k1')
  const scalar=Buffer.from(key.export({format:'jwk'}).d,'base64url')
  try{
   const signing=new e.SigningKey(scalar)
   assert.equal(e.computeAddress(signing.publicKey),seats[seat])
   return signing.sign(e.TypedDataEncoder.hash(req.domain,req.types,req.value)).serialized
  }finally{scalar.fill(0)}
 }finally{pem.fill(0)}
}

// Independent local certificates can differ in which votes arrived first.
// Group strictly by a reconstructed typed-data hash and bind each host to
// its four enrolled keys. Invalid packets cannot veto a second healthy host.
export function collect(req,seats,packets){
 const digest=e.TypedDataEncoder.hash(req.domain,req.types,req.value)
 const valid=new Map()
 for(const {host,rows} of packets){
  if(!Number.isInteger(host)||host<0||host>=3||!Array.isArray(rows)||rows.length>4)continue
  for(const row of rows){
   try{
    const {seat,signature}=row
    if(Number.isInteger(seat)&&Math.floor(seat/4)===host&&e.isHexString(signature,65)&&
       e.recoverAddress(digest,signature)===seats[seat])valid.set(seat,signature)
   }catch{}
  }
 }
 assert(valid.size>=8,'waiting for matching seat approvals')
 return [...valid.values()]
}

export function heartbeat(data,commit,{keys,pin}){
 const r=verifyEpochBlock(data,commit.height,keys,pin)
 assert.equal(r.root,commit.root)
 assert.equal(r.parent,commit.parent)
 assert.equal(createHash('sha3-256').update(r.body).digest('hex'),commit.tx)
 return r.root
}
