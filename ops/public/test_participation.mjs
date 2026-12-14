import assert from 'node:assert/strict'
import test from 'node:test'
import {reconcile,state,proofURL} from '../../sites/explorer/votes.mjs'
import {network,standby} from '../../sites/explorer/network/roster.mjs'
const block={chain:network,height:79452,validator_count:12,roster:standby,quorum:8,profile:'ARQ_CAT5_BLOCK_V1',
  seats:[0,1,2,3,4,9,10,11],votes:10,root:'a'.repeat(64),archive_sha256:'b'.repeat(64)}
const row={height:block.height,root:block.root,archive_sha256:block.archive_sha256,certificate:block.seats,
 voted:Array.from({length:12},(_,i)=>i)}
const observe=(changes={},chain=network)=>reconcile(block,{chain,blocks:[{...row,...changes}]})
test('separate observed signatures from certificate and precommit counts',()=>{
  assert.equal(state(observe(),4),'included')
  assert.equal(state(observe(),6),'voted')
  assert.equal(state(observe({voted:block.seats}),7),'unknown')
  assert.equal(state(reconcile(block,null),7),'unknown')
  assert.equal(proofURL(79452,7,'voted'),'/v1/participation/79452/7.vote')
  assert.equal(proofURL(79452,4,'included'),'/v1/blocks/79452/finality/4.vote')
  assert.equal(proofURL(79452,6,'unknown'),null)
})
test('never carry a vote to another height or merge different certificates',()=>{
  for(const changes of [{height:79451},{root:'c'.repeat(64)},{archive_sha256:'d'.repeat(64)},
    {voted:[...block.seats,7,7]},{certificate:row.voted},{voted:[0,2,3,4,5,6,7,8]},
    {voted:[...row.voted,12]},{voted:[1,2,3,4,6,9,10,11]}])
     assert.equal(state(observe(changes),6),'unknown')
  assert.equal(state(observe({},'other'),6),'unknown')
  assert.equal(reconcile({...block,roster:'bad'},{}),null)
})
