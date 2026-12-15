import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deployment} from './mainnet-binding.mjs'
import {limits,review} from './limit-review.mjs'
const u=10n**18n,{guardian,token,verifier}=deployment
const s={guardian,token,verifier,oldTreasury:guardian,oldToken:token,oldCap:8000000n*u,oldBacking:6n*u,available:7999995n*u,
 outstanding:5n*u,oldBalance:8000001n*u,currentBalance:u,backing:u,used:u,day:2n*u,cap:10n*u,single:u}
test('capacity adds no new liquidity and old backing is excluded',()=>{
 const p=limits(['8000000','10000','100000'])
 const r=review(s,p)
 assert.equal(r.withdrawableToOldTreasury,7999995n*u)
 assert.equal(r.currentBackingToPreserve,u)
 assert.equal(r.unspentRollingLimit,u)
 assert.equal(r.proposedCapacity,8000000n*u)
 for(const change of [{oldBalance:0n},{backing:0n},{outstanding:6n*u},{used:3n*u},{oldTreasury:token},{oldToken:guardian}])
  assert.throws(()=>review({...s,...change},p))
})
test('reject zero, mixed decimals, misordered or oversized limits',()=>{
 for(const x of [['1','1'],['10','0','3'],['2','1.5','2'],['10','5','4'],['10','1','11'],['9'.repeat(44),'1','1']])
  assert.throws(()=>limits(x))
})
