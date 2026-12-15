import {keys,reg} from '../signer/keys.mjs'
import {getBytes,Transaction} from 'ethers'
import {strict as assert} from 'node:assert'
const seed=crypto.getRandomValues(new Uint8Array(160))
const one=await keys(seed,async v=>{
 assert.equal(getBytes(v.data).length,2656)
 const r=await v.sign({to:reg,nonce:0,gasLimit:100000n,gasPrice:1000000000n,chainId:0x41525101,type:0,value:0n,data:v.data})
 assert.equal(getBytes(r.proof).length,34419)
 assert.equal(Transaction.from(r.raw).from,v.account)
 return v.commitment
})
assert.equal(one,await keys(seed,v=>v.commitment))
seed.fill(0)
console.log('Protected account derivation and both local signatures passed')
