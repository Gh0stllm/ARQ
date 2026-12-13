// Authenticate the signed inputs and state roots. Token reproduction needs the portable decoder.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {verifyBlock} from './qwen-receipt.mjs'

const local=path=>readFileSync(new URL('../'+path,import.meta.url))
const keys=local('bin/arq-local-validator/src/mainnet/category5-roster.bin')
const run=JSON.parse(local('ops/qwen/execution/tuned-run.json'))
const hash=(input,name='sha3-256')=>createHash(name).update(input).digest('hex')
const hex=(buf,start,len=32)=>buf.subarray(start,start+len).toString('hex')
const request='fd0985056c6fbd93d2eeac2f199896d2c6b6c0206a82eea45fe5553aa680f142'
assert.equal(run.records.length,6)
assert.equal(run.model,'b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea')
assert.equal(run.fee_base_units,14740000)
for(const [i,row] of run.records.entries()){
  const {height,step}=row
  assert.equal(height,63168+i)
  const cert=readFileSync(join(process.argv[2],height+'.bin'))
  assert.equal(hash(cert,'sha256'),row.cert_sha256)
  const {body,votes,digest}=verifyBlock(cert,height,keys)
  assert.equal(votes,4)
  assert.equal(digest,row.body_id)
  const vote=cert.length-votes*34622
  assert.equal(hex(cert,vote+161),row.root)
  assert.equal(hex(cert,vote+97),step.parent)
  if(i)assert.equal(run.records[i-1].root,step.parent)
  assert.equal(body.toString('ascii',0,15),'ARQ_QWEN_STEP_2')
  assert.equal(hex(body,55),step.parent)
  assert.equal(body.readBigUInt64LE(47),BigInt(height))
  assert.equal(step.request,request)
  assert.equal(step.model,run.model)
  assert.equal(step.cursor,i*20)
  assert.equal(step.count,20)
  if(i===0){
    assert.equal(body[87],0)
    const call=body.subarray(92,92+body.readUInt32LE(88))
    assert.equal(hash(call),request)
    assert.equal(hex(call,34),step.sponsor)
    assert.equal(hex(call,115),run.model)
    assert.equal(call.readBigUInt64LE(90),BigInt(run.fee_base_units))
    assert.equal(call[182],120)
    assert.equal(call[183],18)
    assert.deepEqual(Array.from({length:18},(_,j)=>call.readUInt32LE(184+j*4)),step.prompt)
    assert.equal(body[92+call.length],20)
  }else{
    assert.equal(body[87],5)
    assert.equal(hex(body,88),request)
    assert.equal(body[120],step.cursor)
    assert.equal(body[121],20)
  }
  console.log(height,votes,'Category 5 vote pairs',row.root)
}
