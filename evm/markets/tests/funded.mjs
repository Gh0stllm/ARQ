import assert from 'node:assert/strict'
import {toQuantity,ZeroAddress} from 'ethers'
import {issuer,predicted,seed} from '../luma-config.mjs'
import {factoryAddress,lumaAddress} from '../release.mjs'
import {creation,seedReview,verifySeed} from '../funded.mjs'
import {factory,market,funded} from '../compile.mjs'
import {curve} from '../web/curve.mjs'
import {supply,unit} from '../web/math.mjs'
import {prepare} from '../prepare.mjs'

function mock(changes={}){
 return async (method,params)=>{
  const a=params[0]
  if(method==='eth_getCode')return a===factoryAddress?factory.runtime:a===lumaAddress?market.runtime:changes.code??'0x'
  if(method==='eth_call'){
   const c=a.to===factoryAddress?factory:a.to===lumaAddress?market:funded
   const name=c.abi.parseTransaction(a).name
   const values={marketOf:lumaAddress,symbol:'LUMA',reserve:0n,balanceOf:supply,predecessor:lumaAddress,initialReserve:seed,totalSupply:supply}
   return c.abi.encodeFunctionResult(name,[changes[name]??values[name]])
  }
  if(method==='eth_getTransactionCount')return a===issuer?(params[1]==='pending'?changes.pending??3:3):0
  if(method==='eth_estimateGas')assert.deepEqual(a,{from:issuer,value:toQuantity(10n**22n),data:creation(100048n)})
  const defaults={eth_getBalance:10n**22n+1562961n*unit,eth_blockNumber:100000,eth_chainId:0x41525101,
   eth_gasPrice:unit,arq_accountPolicy:'protected',eth_estimateGas:995326}
  assert(Object.hasOwn(defaults,method))
  return changes[method]??defaults[method]
 }
}
const review=await seedReview(mock(),issuer)
assert.equal(review.transaction.gasLimit,1099858n)
assert.equal(review.transaction.value,10n**22n)
assert.equal(review.transaction.to,null)
for(const bad of [{pending:4},{code:'0x01'},{marketOf:predicted},{eth_getBalance:10n**22n},{reserve:1},{balanceOf:supply-1n},
 {eth_chainId:1},{eth_gasPrice:1},{eth_estimateGas:1500001},{arq_accountPolicy:'standard'}])
 await assert.rejects(seedReview(mock(bad),issuer))
await assert.rejects(seedReview(mock(),predicted))
await assert.rejects(prepare(mock(),issuer,{action:'buy',factory:factoryAddress,market:lumaAddress,ticker:'LUMA'}))
const log=(name,args)=>({address:predicted,...funded.abi.encodeEventLog(name,args)})
const r={from:issuer,to:null,status:'0x1',contractAddress:predicted,logs:[
 log('Transfer',[ZeroAddress,predicted,supply]),log('Seeded',[issuer,lumaAddress,seed])]}
await verifySeed(mock({code:funded.runtime}),r)
for(const bad of [{code:market.runtime},{predecessor:issuer},{initialReserve:seed-1n}])
 await assert.rejects(verifySeed(mock({code:funded.runtime,...bad}),r))
await assert.rejects(verifySeed(mock({code:funded.runtime}),{...r,logs:[r.logs[0],log('Seeded',[issuer,lumaAddress,seed-1n])]}))

assert.equal(curve(seed,supply,true).spot,10)
assert.throws(()=>curve(seed-1n,supply,true))
let x=seed,y=supply,paid=0n
for(let i=1n;i<=10000n;i++){
 const buy=i%3n!==0n,amount=buy?(i*337n%233n+1n)*unit:(supply-y)/3n
 const a=amount*997n,k=x*y
 const out=buy?y*a/(x*1000n+a):x*a/(y*1000n+a)
 assert(out>0n)
 x+=buy?amount:-out
 y+=buy?-out:amount
 paid+=buy?amount:-out
 assert(x*y>=k&&x===paid+seed&&x>=seed&&y>0n&&y<=supply)
 const state=curve(x,y,true)
 assert(state.start<=x&&x<state.end&&state.spot>=10)
}
console.log('Funded deployment, refusal paths, mint and seed verification, 10,000 synthetic swaps passed')
