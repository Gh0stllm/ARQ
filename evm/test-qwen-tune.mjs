// Tamper with copies in memory. The public evidence on disk remains untouched.
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {strict as assert} from 'node:assert'
const read = fs.readFileSync
const check = async label => import('./verify-qwen-tune.mjs?'+label)
await check('positive')
const alter = {
  vote(bytes){
    const end=39+bytes.readUInt32LE(35)
    const sig=end+2+4*3312+203
    bytes[sig]^=1
    return bytes
  },
  hashSignature(bytes){
    const end=39+bytes.readUInt32LE(35)
    bytes[end+2+4*3312+4830]^=1
    return bytes
  },
  output(bytes){
    const events=bytes.toString().trim().split('\n').map(x=>JSON.parse(x))
    events.find(x=>x.output?.length).output[0]^=1
    return Buffer.from(events.map(x=>JSON.stringify(x)).join('\n'))
  },
  truncate(bytes){
    return bytes.subarray(0,bytes.length-1)
  }
}
for(const [label,change] of Object.entries(alter)){
  const target=label==='output'?'/slots.jsonl':'/certificates.bin'
  fs.readFileSync=function(file,...args){
    const content=read(file,...args)
    return String(file).endsWith(target)?change(content):content
  }
  syncBuiltinESMExports()
  try {
    await assert.rejects(check(label),{code:'ERR_ASSERTION'})
    console.log('Rejected',label)
  } finally {
    fs.readFileSync=read
    syncBuiltinESMExports()
  }
}
