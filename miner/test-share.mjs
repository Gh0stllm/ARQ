// Check the bundled pool against an independent Node SHA3-256 implementation.
import {createHash,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
const address=randomBytes(32).toString('hex')
const site='http://127.0.0.1:7331'
async function post(route,body,status=200,origin=site){
 const response=await fetch(site+route,{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(body),redirect:'error'})
 assert.equal(response.status,status)
 if(status===200){
  const data=await response.json()
  assert.equal(data.trial,true)
  return data
 }
 await response.text()
}
await post('/job',{address},400,'https://unrelated.invalid')
await post('/job',{address:'0'.repeat(64)},400)
const {seed}=await post('/job',{address})
const prefix=createHash('sha3-256').update('ARQ/WORK/TRIAL/1/'+seed+'/'+address+'/')
const buf=Buffer.alloc(8)
let share
for(let nonce=0;nonce<500000;nonce++){
 buf.writeBigUInt64LE(BigInt(nonce))
 const digest=prefix.copy().update(buf).digest()
 if(digest.readUInt16BE(0)<8){share={address,seed,nonce,hash:digest.toString('hex')};break}
}
assert(share)
await post('/share',{...share,address:randomBytes(32).toString('hex')},400)
await post('/share',{...share,hash:'f'.repeat(64)},400)
await post('/share',{...share,nonce:String(share.nonce)},400)
assert.equal((await post('/estimate',{address})).units,'0')
assert.equal((await post('/share',share)).accepted,true)
await post('/share',share,400)
assert.equal((await post('/estimate',{address})).units,'1000000000000')
console.log('Verified SHA3 share, invalid submissions, replay protection and trial-only budget.')
