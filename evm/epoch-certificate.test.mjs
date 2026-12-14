import test from 'node:test'
import assert from 'node:assert/strict'
import { ml_dsa65 as a, ml_dsa87 as b } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as c } from '@noble/post-quantum/slh-dsa.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { verifyEpochBlock, keyDigests, chain } from './epoch-certificate.mjs'

const hex=s=>Buffer.from(s,'hex'),tag=s=>Buffer.from(s)
const cat=Buffer.concat, sha=(...parts)=>sha3_256(cat(parts))
const u64=i=>{const x=Buffer.alloc(8);x.writeBigUInt64LE(BigInt(i));return x}
test('12-seat activation and malformed certificates',()=>{
  const members=Array.from({length:12},()=>[a.keygen(),b.keygen(),c.keygen()])
  const keys={legacy:cat(members.map(([k])=>cat([Buffer.of(1),k.publicKey]))),
              category:cat(members.map(([,m,s])=>cat([m.publicKey,s.publicKey])))}
  const first=100, parent='11'.repeat(32),network=hex(chain)
  const pin={first,parent,...keyDigests(keys,12)}
  const body=tag('ARQ epoch verifier test only')
  const header=cat([tag('ARQ_LOCAL_COMMIT_V2'),u64(first),u64(0),Buffer.of(body.length,0,0,0),body])
  const fields=cat([hex(parent),sha(body),hex('33'.repeat(32))])
  const ctx=tag('ARQ_CAT5_BLOCK_V1'),domain=tag('ARQ_VOTE_V1')
  const statement=cat([ctx,network,hex(pin.roster),u64(first),u64(0),fields,u64(1),Buffer.of(1)])
  const block=sha(tag('ARQ_LOCAL_BLOCK_V1'),hex(pin.committee),fields)
  const legacy=[],strong=[]
  for(let i=4;i<12;i++){
    const [k,m,s]=members[i]
    const v=cat([domain,network,hex(pin.committee),u64(first),u64(0),Buffer.of(2,i,0,1),block])
    legacy.push(cat([Buffer.of(i,0,1),a.sign(v,k.secretKey,{context:domain})]))
    const msg=cat([statement,Buffer.of(i)])
    strong.push(cat([msg,b.sign(msg,m.secretKey,{context:ctx}),c.sign(msg,s.secretKey,{context:ctx})]))
  }
  const pack=(l=legacy,r=strong)=>cat([header,Buffer.of(l.length),...l,Buffer.of(r.length),...r])
  const good=pack()
  const verify=(bytes,p=pin)=>verifyEpochBlock(bytes,first,keys,p)
  assert.equal(verify(good).strong,8)
  assert.throws(()=>verify(good,null))
  assert.throws(()=>verify(good,{...pin,first:first+1}))
  assert.throws(()=>verify(good,{...pin,parent:'aa'.repeat(32)}))
  assert.throws(()=>verify(pack(legacy.slice(1))))
  assert.throws(()=>verify(pack(legacy,strong.slice(1))))
  assert.throws(()=>verify(pack([legacy[1],...legacy.slice(1)])))
  assert.throws(()=>verify(pack(legacy,[strong[1],...strong.slice(1)])))
  assert.throws(()=>verify(cat([good,Buffer.of(0)])))
  for(const pos of [39,header.length+5,good.length-30000,good.length-1]){
    const damaged=Buffer.from(good)
    damaged[pos]^=1
    assert.throws(()=>verify(damaged))
  }
})
