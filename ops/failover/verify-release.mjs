// Usage: node ops/failover/verify-release.mjs TRANSITION LAST_BLOCK FIRST_BLOCK [NEXT_BLOCK...]
// Use the locally installed release pin. No endpoints or signing keys are required.
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyBoundary} from '../../evm/epoch-handoff.mjs'
import {chain,original,verifyEpochBlock} from '../../evm/epoch-certificate.mjs'

const pin=JSON.parse(read(new URL('./mainnet-release.json',import.meta.url)))
const [file,last,first,...more]=process.argv.slice(2)
assert(first,'Supply transition.bin, last and first committed certificates')
const data=read(file)
assert.equal(createHash('sha256').update(data).digest('hex'),pin.transition_sha256)
assert.equal(pin.chain,chain)
assert.equal(pin.beforeCommittee,original.committee)
assert.equal(pin.beforeRoster,original.roster)
let at=0
function take(n){
  assert(at+n<=data.length)
  const part=data.subarray(at,at+n)
  at+=n
  return part
}
const newKeys={legacy:take(12*1953),category:take(12*2656)}
const oldKeys={legacy:newKeys.legacy.subarray(0,4*1953),category:newKeys.category.subarray(0,4*2656)}
const [a,b]=take(2)
assert(a>=3 && a<=4 && b>=8 && b<=12)
const endorsements=n=>Array.from({length:n},()=>({seat:take(1)[0],signature:take(3309+4627+29792)}))
const release=endorsements(a),accept=endorsements(b)
assert.equal(at,data.length)
const tip={chain,height:pin.first-1,root:pin.parent}
let block=verifyBoundary({pin,tip,oldKeys,newKeys,release,accept,lastBlock:read(last),firstBlock:read(first)})
assert.equal(block.root,pin.first_root)
function report({height,root,strong,legacy}){
  console.log(JSON.stringify({height,root,strong,legacy}))
}
report(block)
for(const next of more){
  const result=verifyEpochBlock(read(next),block.height+1,newKeys,pin)
  assert.equal(result.parent,block.root)
  report(result)
  block=result
}
