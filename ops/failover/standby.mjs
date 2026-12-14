// Only public, host-local exports in seat order. No automatic enrollment.
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {keyDigests,original,chain} from '../../evm/epoch-certificate.mjs'
const [first,second]=process.argv.slice(2)
const active={
  legacy:read(new URL('../../bridge/burn-verifier/src/voting-roster.bin',import.meta.url)),
  category:read(new URL('../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))
}
assert.deepEqual(keyDigests(active,4),original)
const cat=[active.category],legacy=[active.legacy],peer=[]
const manifests=[]
for(const file of [first,second]){
 const bundle=read(file)
 assert.equal(bundle.length,4*6562)
 manifests.push(createHash('sha256').update(bundle).digest('hex'))
 for(let p=0;p<bundle.length;p+=6562){
   legacy.push(bundle.subarray(p,p+1953))
   assert.equal(bundle[p+1953],1)
   peer.push(bundle.subarray(p+1953,p+3906))
   cat.push(bundle.subarray(p+3906,p+6562))
 }
}
const keys={category:Buffer.concat(cat),legacy:Buffer.concat(legacy)}
const authorities=new Set(peer.map(p=>p.toString('hex')))
assert.equal(authorities.size,8)
for(let i=0;i<12;i++)assert(!authorities.has(keys.legacy.subarray(i*1953,(i+1)*1953).toString('hex')))
console.log(JSON.stringify({status:'inactive',chain,first:null,seats:12,quorum:8,
 ...keyDigests(keys,12),publicExportSha256:manifests},null,2))
