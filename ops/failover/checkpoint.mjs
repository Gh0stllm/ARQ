// Read-only audit of an exported public checkpoint and its finalized successors.
import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import {verifyEpochBlock,chain,keyDigests} from '../../evm/epoch-certificate.mjs'
import assert from 'node:assert/strict'
const [base,trial]=process.argv.slice(2)
const snapshot=read(join(base,'val-0/db/snapshot'))
assert.equal(snapshot.subarray(0,15).toString(),'ARQ_LOCAL_DB_V1')
assert.equal(snapshot.subarray(15,47).toString('hex'),chain)
const height=Number(snapshot.readBigUInt64LE(47))
function loadKeys(dir,n){
  return {legacy:Buffer.concat(Array.from({length:n},(_,i)=>read(join(dir,'public','vote-'+i)))),
      category:n===4?read(new URL('../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url)):
        Buffer.concat(Array.from({length:n},(_,i)=>read(join(dir,'cat'+i,'key.pub'))))}
}
const keys=loadKeys(base,4)
let root=null,legacy=0,strong=0,transfers=0
const roots=[]
for(let h=height;h<=height+21;h++){
  const bytes=read(join(base,'certs',String(h)))
  const result=verifyEpochBlock(bytes,h,keys)
  if(root!==null){
    assert.equal(result.parent,root)
    const body=result.body
    assert.equal(body.subarray(0,21).toString(),'ARQ_TRANSFER_BATCH_V1')
    assert(body[21]>=1&&body[21]<=3)
    transfers+=body[21]
  }
  root=result.root
  roots.push(root)
  legacy+=result.legacy
  strong+=result.strong
}
const report={height,roots,legacy,strong,transfers}
if(trial){
  const next=loadKeys(trial,12)
  report.shadow=keyDigests(next,12)
  for(const [field,width] of [['legacy',1953],['category',2656]]){
    for(let i=0;i<4;i++)assert(!next[field].includes(keys[field].subarray(i*width,(i+1)*width)))
  }
}
console.log(JSON.stringify(report))
