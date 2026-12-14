import test from 'node:test'
import assert from 'node:assert/strict'
import {network,standby,roster} from '../../sites/explorer/network/roster.mjs'
import {recordedSeats} from '../../sites/explorer/monitor.mjs'
const b={chain:network,profile:'ARQ_CAT5_BLOCK_V1',height:100,root:'1'.repeat(64),votes:3,seats:[0,1,3]}
const next={...b,validator_count:12,quorum:8,roster:standby,votes:8,seats:[0,1,2,3,8,9,10,11]}
test('Only trusted release data may change the displayed committee',()=>{
  assert.deepEqual(recordedSeats(b),b.seats)
  assert.deepEqual(recordedSeats(next),[])
  assert.equal(roster({...next,first:100}),null)
  assert.equal(roster(next,101),null)
  assert.equal(roster(b,100),null)
  assert.equal(roster(b,101).count,4)
  assert.deepEqual(roster(next,100),{count:12,quorum:8,seats:next.seats})
})
test('Reject conflicting or malformed vote reports',()=>{
  for(const change of [{votes:4},{chain:''},{profile:''},{root:null},{height:1.5},{seats:[0,0,1]},{seats:[0,1,4]},{seats:[0,1,2.1]},{votes:2,seats:[0,3]}])
    assert.equal(roster({...b,...change}),null)
  for(const change of [{roster:''},{quorum:7},{seats:[0,1,2,3,4,5,6,6]},{votes:7,seats:[0,1,2,3,4,5,6]}])
    assert.equal(roster({...next,...change},100),null)
})

test('The production boundary accepts different precommit and Category 5 counts',()=>{
  const first={...next,height:79125,votes:10}
  assert.deepEqual(recordedSeats(first),next.seats)
  assert.deepEqual(recordedSeats({...first,height:79124}),[])
  assert.deepEqual(recordedSeats({...b,height:79125}),[])
  for(const votes of [7,13,'8',null,8.5]) assert.equal(roster({...first,votes}),null)
  assert.equal(roster({...first,seats:first.seats.slice(0,7)}),null)
})
