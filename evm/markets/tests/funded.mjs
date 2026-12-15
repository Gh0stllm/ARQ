import assert from 'node:assert/strict'
import {toBeHex,ZeroAddress} from 'ethers'
import {issuer,predicted,seed} from '../luma-config.mjs'
import {factoryAddress,lumaAddress} from '../release.mjs'
import {seedReview,verifySeed} from '../funded.mjs'
import {factory,market,funded} from '../compile.mjs'
import {curve} from '../web/curve.mjs'
import {supply,unit} from '../web/math.mjs'
import {prepare} from '../prepare.mjs'

function mock(changes={}){
 return async (method,params)=>{
  const a=params[0]
  if(method==='eth_getCode')return a===factoryAddress?factory.runtime:a===lumaAddress?market.runtime:changes.code??'0x'
  if(method==='eth_call'){
   if(a.to.endsWith('00fb'))return toBeHex(1,32)
   const c=a.to===factoryAddress?factory:a.to===lumaAddress?market:funded
   const name=c.abi.parseTransaction(a).name
   const values={quote:123456789n,marketOf:lumaAddress,symbol:'LUMA',reserve:0n,balanceOf:supply,predecessor:lumaAddress,initialReserve:seed,totalSupply:supply}
   return c.abi.encodeFunctionResult(name,[changes[name]??values[name]])
  }
  if(method==='eth_getTransactionCount')return a===issuer?(params[1]==='pending'?changes.pending??3:3):0
  if(method==='eth_estimateGas')assert.equal(a.to,predicted)
  const defaults={eth_getBalance:10n**22n+1562961n*unit,eth_blockNumber:100000,eth_chainId:0x41525101,
   eth_gasPrice:unit,arq_accountPolicy:'protected',eth_estimateGas:995326}
  assert(Object.hasOwn(defaults,method))
  return changes[method]??defaults[method]
 }
}
await assert.rejects(seedReview(mock(),issuer))
const request={action:'buy',factory:factoryAddress,market:predicted,ticker:'LUMA',slippageBps:50,amount:25n*unit}
const valid=mock({code:funded.runtime})
for(const action of ['buy','sell']){
 const {transaction:t}=await prepare(valid,issuer,{...request,action})
 assert.equal(t.to,predicted)
 assert.equal(t.value,action==='buy'?25n*unit*unit:0n)
 assert.equal(funded.abi.parseTransaction(t).name,action)
}
await assert.rejects(prepare(valid,issuer,{...request,market:lumaAddress}))
for(const bad of [{code:market.runtime},{marketOf:predicted},{initialReserve:0n},{predecessor:issuer}])
 await assert.rejects(prepare(mock({code:funded.runtime,...bad}),issuer,request))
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
