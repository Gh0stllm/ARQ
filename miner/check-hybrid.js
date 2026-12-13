// Evaluate the work from a disposable validator run with the same engine used by the UI.
// No secret files, wallet signing or public RPC access are needed.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {engine,meets,verify,hex} from './work.js'
const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse)
const applicants=new Map(rows.filter(r=>r.event==='standby').map(r=>[r.seat,r.wallet]))
const seen=new Set()
for(const row of rows.filter(r=>r.event==='block'&&r.work.seed)){
 const {seed,address,nonce,seat}=row.work
 assert.equal(address,applicants.get(Number(seat)))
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
assert.equal(seen.size,6)
console.log('All 6 admission shares reproduce with the public miner work engine.')
