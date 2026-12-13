import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {verifyAnswer,inclusion,verifyAnchor,verifyBlock} from './qwen-receipt.mjs'

const sample=fileURLToPath(new URL('../sites/explorer/qwen/sample.py',import.meta.url))
const {record,proof,expected}=JSON.parse(execFileSync('python3',['-B',sample]))
test('four pairs of AI signatures over the recorded question and answer',()=>{
  assert.equal(verifyAnswer(record).root,record.root)
  assert.throws(()=>verifyAnswer({...record,result:{...record.result,text:'changed'}}))
  assert.throws(()=>verifyAnswer({...record,request:{...record.request,index:37}}))
  const keys=record.keys.slice()
  keys[2]=keys[0]
  assert.throws(()=>verifyAnswer({...record,keys}))
  keys[2]=record.keys[2]
  const key=Buffer.from(keys[3],'base64')
  key[key.length-1]^=1
  keys[3]=key.toString('base64')
  assert.throws(()=>verifyAnswer({...record,keys}))
})
test('membership binds root, count, path length and position',()=>{
  assert.equal(inclusion(record.root,proof),expected)
  for(const change of [{index:1},{count:27},{siblings:proof.siblings.toReversed()}]){
    assert.notEqual(inclusion(record.root,{...proof,...change}),expected)
  }
  for(const change of [{count:0},{count:10001},{index:-1},{index:28},{index:0.25},{siblings:[]}]){
    assert.throws(()=>inclusion(record.root,{...proof,...change}))
  }
})
test('reject an unrelated genuine block, modified votes, body and roster',
  {skip:!process.env.ARQ_PUBLIC_CERT},()=>{
  const cert=fs.readFileSync(process.env.ARQ_PUBLIC_CERT)
  const keys=fs.readFileSync(new URL('../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))
  const h=60896
  const result=verifyBlock(cert,h,keys)
  assert.equal(result.votes,4)
  assert.throws(()=>verifyAnchor(record,{...proof,height:h},cert,keys))
  assert.throws(()=>verifyBlock(cert,h+1,keys))
  for(const offset of [0,19,27,39,cert.length-1,cert.length-34419]){
    const changed=Buffer.from(cert)
    changed[offset]^=1
    assert.throws(()=>verifyBlock(changed,h,keys))
  }
  const changed=Buffer.from(keys)
  changed[5]^=1
  assert.throws(()=>verifyBlock(cert,h,changed))
})
test('mainnet block 61228 binds the Qwen receipt and native payment',
  {skip:!process.env.ARQ_QWEN_CERT},()=>{
  const cert=fs.readFileSync(process.env.ARQ_QWEN_CERT)
  const keys=fs.readFileSync(new URL('../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))
  const sample=JSON.parse(fs.readFileSync(new URL('../ops/qwen/anchor/mainnet/receipt.json',import.meta.url)))
  assert.deepEqual(verifyAnchor({root:sample.receipt},sample.proof,cert,keys),{
    height:61228,votes:4,digest:sample.digest,commitment:sample.commitment
  })
  assert.throws(()=>verifyAnchor({root:'00'.repeat(32)},sample.proof,cert,keys))
})
