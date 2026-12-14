import assert from 'node:assert/strict'
import test from 'node:test'
import {ethers as e} from 'ethers'
import {checkEscrow,checkReceipt,reviewOpening} from './review-opening.mjs'

const to=e.getAddress('0xbf4ab519b1ad966305100921c4b2fc5e72b0dae9')
const from=e.getAddress('0x8d6b11cfdf079e27c17e05cb7ea81235887691c6')
const escrow=e.getAddress('0x06749a7162b0de81ff6d28466b6f58428778a01a')
const TOKEN=e.getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
const canonical=e.id('block'),hash=e.id('tx'),parent=e.id('parent'),epoch=e.id('epoch')
const request={value:{first:70001,parent,epoch,roster:e.id('roster')}}
const transaction={to,from,hash,value:0n,blockHash:canonical,blockNumber:123,chainId:4663n,data:'0x1234'}
const receipt={...transaction,status:1,logs:[{address:to,topics:[e.id('Bound(uint64,bytes32,bytes32)')],
 data:e.AbiCoder.defaultAbiCoder().encode(['uint64','bytes32','bytes32'],[70001,parent,epoch])}]}
const params={transaction,receipt,canonical,expected:{data:transaction.data},request}

test('require an exact canonical guardian binding',async()=>{
  checkReceipt(params)
  for(const delta of [{status:0},{hash:e.ZeroHash},{logs:[]},{logs:receipt.logs.concat(receipt.logs)},
      {logs:[{...receipt.logs[0],data:'0x'}]},{from:TOKEN},{to:TOKEN},{blockHash:e.id('other')}]){
    assert.throws(()=>checkReceipt({...params,receipt:{...receipt,...delta}}))
  }
  for(const delta of [{chainId:1n},{value:1n},{data:'0x1235'},{from:escrow},{to:escrow}]){
    assert.throws(()=>checkReceipt({...params,transaction:{...transaction,...delta}}))
  }
  await assert.rejects(reviewOpening({send:async()=> '0x1'}))
})

test('require untouched pilot and exact epoch',()=>{
  const unit=10n**18n
  const asset={TOKEN,guardian:from,verifier:to,paused:true,generation:1n,capacity:10n*unit,
    singleLimit:unit,dayLimit:2n*unit,depositNonce:0n,reserve:0n}
  const proof={escrow,first:70001n,epoch,rosterCommitment:request.value.roster}
  checkEscrow(asset,proof,0n,request)
  for(const o of [asset,proof]){
    for(const k of Object.keys(o)){
      const changed={...o,[k]:null}
      assert.throws(()=>checkEscrow(o===asset?changed:asset,o===proof?changed:proof,0n,request))
    }
  }
  assert.throws(()=>checkEscrow(asset,proof,1n,request))
})
