import {decodeHandoff,bindingRequest} from './boundary.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const prefix=12*(1953+2656),stride=1+3309+4627+29792
function bundle(){
 const raw=Buffer.alloc(prefix+2+11*stride)
 raw.set([3,8],prefix)
 for(const [i,seat] of [0,1,2,4,5,6,7,8,9,10,11].entries())raw[prefix+2+i*stride]=seat
 return raw
}
test('reject malformed, repeated, wrong-role and untrusted validator bundles',()=>{
 const raw=bundle(),decoded=decodeHandoff(raw)
 assert.equal(decoded.release.length,3)
 assert.equal(decoded.accept.length,8)
 assert.equal(decoded.accept[7].seat,11)
 assert.equal(decoded.accept[0].signature.length,stride-1)
 assert.throws(()=>decodeHandoff(raw.subarray(1)))
 assert.throws(()=>decodeHandoff(Buffer.concat([raw,Buffer.of(0)])))
 for(const [offset,v] of [[0,2],[1,7],[2,4],[2+stride,0],[2+3*stride,5],[2+10*stride,12]]){
   const bytes=bundle()
   bytes[prefix+offset]=v
   assert.throws(()=>decodeHandoff(bytes))
 }
 assert.throws(()=>bindingRequest({tip:{chain:'00'.repeat(32),height:11,root:'11'.repeat(32)},bundle:raw}),/stale boundary/)
})
