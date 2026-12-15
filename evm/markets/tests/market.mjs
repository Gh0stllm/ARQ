import assert from 'node:assert/strict'
import {parse,format,supply,unit,quote,swap,validate} from '../web/math.mjs'
let seed=789961
function next(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return BigInt(seed)}
for(const invalid of ['-1','0.0000000001','1e5','0x01','NaN','',' 4'])assert.throws(()=>parse(invalid))
for(const bad of ['A','12A','GH0ST','ARQ','WGH0ST','AB-4','A'.repeat(9)])assert.throws(()=>validate('Star',bad))
for(const bad of ['A  B','   ','<b>','A\nB','a'.repeat(33)])assert.throws(()=>validate(bad,'GOLD'))
const empty={reserve:0n,inventory:supply}
assert.throws(()=>quote(empty,false,unit))
assert.throws(()=>quote(empty,true,0n))
for(let i=0;i<1000;i++){
 let pool={...empty},paid=0n
 for(let j=0;j<50;j++){
  const buy=j===0||(next()>>20n)%2n===1n || supply-pool.inventory<10000000000n
  const amount=buy?next()+unit:(supply-pool.inventory)*(10n+next()%65n)/100n
  assert.equal(parse(format(amount)),amount)
  const out=quote(pool,buy,amount)
  assert.throws(()=>swap(pool,buy,amount,out+1n))
  pool=swap(pool,buy,amount,out)
  paid+=buy?amount:-out
  assert.equal(paid,pool.reserve)
  assert(pool.inventory>0n&&pool.inventory<=supply&&paid>=0n)
 }
 const left=supply-pool.inventory
 const cash=quote(pool,false,left)
 assert(cash<=paid)
 assert.equal(swap(pool,false,left,cash).inventory,supply)
}
console.log('1,000 sequences of 50 swaps plus full exits passed')
