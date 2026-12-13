import assert from 'node:assert/strict'
import {allocation,cap,unit} from './rewards.mjs'
const a='a'.repeat(64),b='b'.repeat(64),shares=new Map([[a,1],[b,3]])
assert.equal(allocation(0n,0n,shares).allocated,'0')
assert.equal(allocation(0n,10n*unit,shares).allocated,String(2n*unit))
assert.equal(allocation(cap,10000n*unit,shares).fundedUnits,'0')
assert.equal(allocation(cap,0n,new Map()).allocated,'0')
assert.throws(()=>allocation(1n,-1n,shares))
assert.throws(()=>allocation(1n,2n,new Map([[a,0]])))
for(let n=1;n<=1000;n++){
 const balance=BigInt(n*2)*unit,fees=BigInt(n*3)*unit
 const data=allocation(balance,fees,new Map([[a,n],[b,1001-n]]))
 const fee=BigInt(data.feeUnits),fund=BigInt(data.fundedUnits),sum=BigInt(data.allocated)
 assert(fee<=fees/5n && fund<=balance && sum<=cap && sum===fee+fund)
 assert.equal(data.rows.reduce((v,r)=>v+BigInt(r.units),0n),sum)
 assert.equal(data.paid,'0')
}
console.log('1,000 budget scenarios passed plus zero, negative, empty and cap boundaries')

// Exercise uneven fees, non-divisible balances and workloads with independent totals.
import {randomInt} from 'node:crypto'
for(let n=0;n<1000;n++){
 const fund=BigInt(randomInt(2000000000000))
 const fees=BigInt(randomInt(6000000000000))
 const workers=new Map(Array.from({length:randomInt(1,40)},(_,i)=>[
  (i+1).toString(16).padStart(64,'0'),randomInt(1,1000000)
 ]))
 const model=allocation(fund,fees,workers)
 const budget=fund+fees/5n>cap?cap:fund+fees/5n
 const count=BigInt([...workers.values()].reduce((x,y)=>x+y))
 let spent=0n
 for(const row of model.rows){
  const amount=budget*BigInt(workers.get(row.address))/count
  assert.equal(row.units,String(amount))
  spent+=amount
 }
 assert.equal(BigInt(model.available),budget)
 assert.equal(BigInt(model.unassigned),budget-spent)
 assert(budget-spent<BigInt(workers.size))
 assert.equal(BigInt(model.feeUnits)+BigInt(model.fundedUnits),spent)
 assert(BigInt(model.feeUnits)<=fees/5n && BigInt(model.fundedUnits)<=fund)
 assert.equal(model.paid,'0')
}
console.log('1,000 randomized multi-wallet reward splits passed')
