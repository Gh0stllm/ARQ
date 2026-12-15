import {strict as assert} from 'node:assert'
import {exclusive,expiredUnused} from '../instant/session.mjs'
let release,entered
const gate=new Promise(resolve=>{release=resolve})
const started=new Promise(resolve=>{entered=resolve})
let active=false,calls=0
const locks={async request(name,opts,fn){
 assert.equal(name,'account')
 assert.equal(opts.ifAvailable,true)
 if(active)return fn(null)
 active=true
 try{return await fn({name})}finally{active=false}
}}
const review=()=>exclusive(locks,'account',async()=>{calls++;entered();await gate})
const a=review()
await started
await assert.rejects(review,/Another tab/)
assert.equal(calls,1)
release()
await a
await assert.rejects(exclusive(null,'account',async()=>{}),/locking/)
const j={out:true,nonce:'6',end:88000}
assert(expiredUnused(j,88000,88000n,6n,false))
for(const patch of [{out:false},{nonce:'7'},{end:null},{end:88001}])
 assert(!expiredUnused({...j,...patch},88000,88000n,6n,false))
for(const args of [[87999,88001n,6n,false],[88000,87999n,6n,false],[88007,88009n,7n,false],[88007,88009n,6n,true]])
 assert(!expiredUnused(j,...args))
console.log('Exclusive review and unused return expiry passed')
