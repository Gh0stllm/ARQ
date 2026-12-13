// Independent verification of the four attested roots on the disposable Qwen network.
// Ordinary precommits and model execution are checked in the Rust replay on the host.
import {ml_dsa87 as ml} from '@noble/post-quantum/ml-dsa.js'
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const file=name=>readFileSync(new URL('../ops/qwen/consensus/evidence/'+name,import.meta.url),'utf8')
const bytes=name=>Buffer.from(file(name+'.b64'),'base64')
const sha=(...args)=>args.reduce((h,x)=>h.update(x),createHash('sha3-256')).digest()
const chain=Buffer.from('d1f735cb02409ed8ed4f8a25ffa1a7004731fcb8886aa1d1cd853151e4d79adf','hex')
const roster=bytes('roster')
const digest=sha('ARQ_CAT5_ROSTER_V1',chain,roster)
assert.equal(digest.toString('hex'),'1591d17c7f5265387397c81639688e9e1031c6dbcd3af3e5551bde958ca5d863')
assert.equal(roster.length,4*2656)
const block=bytes('block45')
assert.equal(block.subarray(0,19).toString(),'ARQ_LOCAL_COMMIT_V2')
assert.equal(block.readBigUInt64LE(19),45n)
const end=39+block.readUInt32LE(35)
assert.equal(block[end],4)
assert.equal(block.length,end+2+4*3312)
assert.equal(block.at(-1),4)
const body=block.subarray(39,end)
assert.equal(body.subarray(0,15).toString(),'ARQ_QWEN_STEP_1')
assert.deepEqual(body.subarray(15,47),chain)
assert.equal(body.readBigUInt64LE(47),45n)
assert.equal(body[87],1)
assert.equal(body[120],4)
assert.equal(body[121],4)
const parent=body.subarray(55,87)
const root=Buffer.from('66bf44f2acd77cfb006e0d70f69f80960dba633b6aa19694c518d8a0bb673e3c','hex')
assert.equal(root.length,32)
const context=Buffer.from('ARQ_CAT5_BLOCK_V1')
const seen=new Set()
for(let i=0;i<4;i++){
  const vote=bytes('vote'+i)
  assert.equal(vote.length,34622)
  const seat=vote[202]
  assert(seat<4&&!seen.has(seat))
  seen.add(seat)
  const msg=Buffer.concat([context,chain,digest,block.subarray(19,35),parent,sha(body),root,
                           bytes('vote0').subarray(193,201),Buffer.from([1,seat])])
  assert.deepEqual(vote.subarray(0,203),msg)
  const key=roster.subarray(seat*2656,(seat+1)*2656)
  assert(ml.verify(vote.subarray(203,4830),msg,key.subarray(0,2592),{context}))
  assert(slh.verify(vote.subarray(4830),msg,key.subarray(2592),{context}))
}
console.log('Staging height 45, four Category 5 pairs verified',sha(body).toString('hex'),root.toString('hex'))
