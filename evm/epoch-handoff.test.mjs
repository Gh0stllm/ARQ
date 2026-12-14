import test from 'node:test'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import { ml_dsa65 as a, ml_dsa87 as b } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as c } from '@noble/post-quantum/slh-dsa.js'
import {chain,keyDigests} from './epoch-certificate.mjs'
import {handoffMessage,verifyBoundary,verifyEndorsements} from './epoch-handoff.mjs'
test('role and checkpoint specific joint endorsement using disposable keys',()=>{
  const keys=Array.from({length:12},()=>[a.keygen(),b.keygen(),c.keygen()])
  const subset=n=>({
    category:Buffer.concat(keys.slice(0,n).flatMap(([,m,h])=>[m.publicKey,h.publicKey])),
    legacy:Buffer.concat(keys.slice(0,n).flatMap(([k])=>[Buffer.of(1),k.publicKey]))
  })
  const prev=subset(4),next=subset(12),old=keyDigests(prev,4)
  const pin={chain,first:123,parent:'ab'.repeat(32),seats:12,quorum:8,
    beforeCommittee:old.committee,beforeRoster:old.roster,...keyDigests(next,12)}
  const sign=(role,seat)=>{
    const msg=handoffMessage(pin,role,seat),ctx={context:Buffer.from('ARQ_ROSTER_HANDOFF_V1')}
    return {seat,signature:Buffer.concat([a,b,c].map((algo,j)=>algo.sign(msg,keys[seat][j].secretKey,ctx)))}
  }
  const rel=[0,1,2].map(i=>sign(0,i)),acc=[0,1,2,3,8,9,10,11].map(i=>sign(1,i))
  const verify=(p=pin,r=rel,s=acc)=>verifyEndorsements(p,prev,next,r,s)
  verify()
  // Optional interop vector. Only public keys and signatures leave this process.
  if(process.env.ARQ_HANDOFF_VECTOR){
    const encode=list=>Buffer.concat(list.map(x=>Buffer.concat([Buffer.of(x.seat),x.signature])))
    writeFileSync(process.env.ARQ_HANDOFF_VECTOR,Buffer.concat([
      next.legacy,next.category,encode(rel),encode(acc)
    ]),{flag:'wx',mode:0o600})
  }
  assert.throws(()=>verify(pin,rel.slice(1)))
  assert.throws(()=>verify(pin,rel,acc.slice(1)))
  assert.throws(()=>verify(pin,rel,[acc[1],...acc.slice(1)]))
  assert.throws(()=>verify(pin,[acc[0],...rel.slice(1)]))
  for(const diff of [{parent:'ee'.repeat(32)},{first:124},{seats:13},{quorum:7},{roster:old.roster},{chain:'ab'.repeat(32)}])
    assert.throws(()=>verify({...pin,...diff}))
  for(const j of [0,3310,7937]){
    const signature=Buffer.from(rel[0].signature)
    signature[j]^=1
    assert.throws(()=>verify(pin,[{seat:0,signature},...rel.slice(1)]))
  }
  assert.throws(()=>verifyBoundary({pin}),/wrong initial epoch/)
})
