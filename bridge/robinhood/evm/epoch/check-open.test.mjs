import {checkOpening} from './check-open.mjs'
import {guardian,box} from './production.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
test('the only eligible opening is a mined generation-two guardian call to the successor',()=>{
 const abi=new e.Interface(['event Status(bool paused,uint64 generation)'])
 const record={address:box,...abi.encodeEventLog('Status',[false,2n])}
 const tx={chainId:4663n,from:guardian,to:box,value:0n,data:'0x16c38b3c'+'0'.repeat(64),
  hash:e.id('open'),blockHash:e.id('canonical'),blockNumber:101,gasLimit:50000n,maxFeePerGas:100n}
 const receipt={...tx,status:1,logs:[record],gasUsed:40000n,gasPrice:90n}
 const block={hash:tx.blockHash,number:101}
 assert.equal(checkOpening(tx,receipt,block).gasWei,'3600000')
 for(const altered of [{value:1n},{chainId:1n},{from:box},{to:guardian},{data:tx.data.slice(0,-1)+'1'}]){
  assert.throws(()=>checkOpening({...tx,...altered},receipt,block))
 }
 for(const altered of [{status:0},{logs:[]},{logs:[record,record]},{blockHash:e.id('other')},{logs:[{...record,data:'0x'}]}]){
  assert.throws(()=>checkOpening(tx,{...receipt,...altered},block))
 }
})
