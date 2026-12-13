// Evaluate the work from a disposable validator run with the same engine used by the UI.
// No secret files, wallet signing or public RPC access are needed.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {engine,meets,verify,hex} from './work.js'
const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse)
const applicants=new Map(rows.filter(r=>r.event==='standby').map(r=>[r.seat,r.wallet]))
const draw=rows.find(r=>r.event==='draw')
const seen=new Set()
const counts=[0,0,0,0]
for(const row of rows.filter(r=>r.event===(draw?'slot':'block')&&r.work.seed)){
 const {seed,address,nonce,seat}=row.work
 const index=Number(seat)
 if(draw){
  assert.equal(index,Math.floor((row.height-5)/4)%4)
  assert.match(address,/^[0-9a-f]{64}$/)
  if(!applicants.has(index))applicants.set(index,address)
  counts[index]++
 }
 assert.equal(address,applicants.get(index))
 assert(!seen.has(seed))
 seen.add(seed)
 const f=engine(seed,address)
 const n=Number(nonce)
 assert(Number.isSafeInteger(n)&&n>=0&&n<1000000)
 for(let i=0;i<n;i++)assert(!meets(f(i)))
 const proof={nonce:n,hash:hex(f(n))}
 assert(verify(seed,address,proof))
 assert(!verify(seed,address,{...proof,nonce:n+1}))
}
if(draw){
 assert.deepEqual(counts,[3,3,3,3])
 assert.equal(new Set(applicants.values()).size,4)
}
assert.equal(seen.size,draw?12:6)
console.log('All '+seen.size+' admission shares reproduce with the public miner work engine.')
