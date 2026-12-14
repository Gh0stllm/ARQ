import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcile} from './bridge-audit.mjs'

const state={supply:10n,fees:10n,spendable:0n,deposits:2n,balances:0n}
const box={reserve:11000000000n,outstanding:1000000000n,available:24000000000n,
           FAST_CAP:25000000000n,depositNonce:2n,balance:35000000000n}
test('legacy fees and paid advances stay separate',()=>{
  assert.equal(reconcile(state,box),true)
  assert.equal(reconcile({...state,fees:9n,spendable:1n,balances:1n},box),false)
})
test('fail on changed backing, capacity, deposits, balance or supply',()=>{
  for(const key of Object.keys(box)){
    const delta=key==='FAST_CAP'?-1n:1n
    assert.throws(()=>reconcile(state,{...box,[key]:box[key]+delta}))
  }
  assert.throws(()=>reconcile({...state,fees:9n},box))
  assert.throws(()=>reconcile({...state,supply:9n,fees:9n},box))
})
