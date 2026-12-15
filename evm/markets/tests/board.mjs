// Run with Playwright available and pass a local --mainnet --custom build folder.
// Every network request is intercepted. Never send transactions in this test.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {getAddress,id,toQuantity} from 'ethers'
import {factory,market} from '../compile.mjs'
import {lumaAddress,factoryAddress} from '../release.mjs'
import {legacyHistory} from '../luma-config.mjs'
import {unit,supply,swap} from '../web/math.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const root=resolve(process.argv[2],'launch')
const b=await chromium.launch()
try{
 const p=await b.newPage()
 p.setDefaultTimeout(6000)
 let count=1,height=100000,fail=false
 const pairs=Array.from({length:8},(_,i)=>({
  address:i?getAddress('0x'+String(i).repeat(40)):lumaAddress,
  name:i?'LongMarketNameWithThirtyTwoChars':'Luma',ticker:i?'TICKER'+i:'LUMA'
 }))
 const zero={inventory:supply,reserve:0n}
 const buy=swap(zero,true,unit,1n)
 const sell=swap(buy,false,supply-buy.inventory,1n)
 const full=swap(zero,true,10n*unit,1n)
 const events=[[true,unit,supply-buy.inventory,buy],[false,supply-buy.inventory,buy.reserve-sell.reserve,sell]].map(([side,input,out,state],i)=>({
  ...market.abi.encodeEventLog(market.abi.getEvent('Trade'),[pairs[1].address,side,input,out,state.reserve,state.inventory]),
  address:lumaAddress,blockNumber:toQuantity(height-3+i)
 }))
 function answer({method,params,id:requestId}){
  let result
  if(method==='eth_blockNumber')result=toQuantity(height)
  else if(method==='eth_chainId')result='0x41525101'
  else if(method==='eth_getLogs')result=events.filter(e=>Number(e.blockNumber)>=Number(params[0].fromBlock))
  else if(method==='eth_getCode')result=params[0]===factoryAddress?factory.runtime:market.runtime
  else{
   assert.equal(method,'eth_call')
   const {to,data}=params[0]
   if(to.endsWith('00fb'))result='0x'+'0'.repeat(64)
   else{
    const c=to===factoryAddress?factory:market
    const {name,args}=c.abi.parseTransaction({data})
    const i=pairs.findIndex(x=>x.address===to)
    const state=[sell,full,buy][i]||zero
    const value={count,markets:pairs[Number(args.at(0))]?.address,marketOf:pairs.find(x=>id(x.ticker)===args.at(0))?.address,
     symbol:pairs[i]?.ticker,name:pairs[i]?.name,reserve:state.reserve,balanceOf:state.inventory}[name]
    result=c.abi.encodeFunctionResult(name,[value])
   }
  }
  return {result,id:requestId,jsonrpc:'2.0'}
 }
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',r=>{
  const url=new URL(r.request().url())
  if(url.origin==='https://launch.arq.fyi')return r.fulfill({path:root+(url.pathname==='/'?'/index.html':url.pathname)})
  if(url.origin!=='https://rpc.arq.fyi'||fail)return r.abort()
  const data=r.request().postDataJSON()
  return r.fulfill({json:Array.isArray(data)?data.map(answer).reverse():answer(data),headers:{'access-control-allow-origin':'*'}})
 })
 await p.goto('https://launch.arq.fyi/')
 await p.waitForSelector('.luma')
 await p.getByText('Trades · 2').click()
 assert.equal(await p.locator('.fill-dot').count(),2)
 assert.match(await p.innerText('.chart-label'),/Sell/)
 await p.locator('.scan').press('Home')
 assert.match(await p.innerText('.chart-label'),/Buy/)
 count=8;height++
 await p.click('#sync')
 await p.waitForSelector('.launch-card:nth-child(8)')
 assert.equal(await p.locator('.launch-card').count(),8)
 assert(await p.locator('#launch .action').isDisabled())
 for(const name of ['At cap','Active','Fees remaining','Awaiting first buy'])assert((await p.innerText('#cards')).includes(name))
 for(const width of [1440,1000,760,390,320]){
  await p.setViewportSize({width,height:800})
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&Array.from(document.querySelectorAll('.launch-card')).every(n=>n.scrollWidth<=n.clientWidth+1)),String(width))
 }
 assert.deepEqual(await p.locator('.trade-link').evaluateAll(links=>links.map(a=>a.hash.slice(1))),pairs.map((x,i)=>i?x.address:new URL(legacyHistory).hash.slice(1)).reverse())
 fail=true
 await p.click('#sync')
 await p.waitForSelector('#feed.stale')
 assert.equal(await p.locator('.launch-card').count(),8)
 fail=false;height+=128
 await p.click('#sync')
 await p.waitForSelector('#feed:not(.stale)')
 assert.equal(await p.locator('.fill-dot').count(),0)
 assert.deepEqual(errors,[])
 console.log('Eight launches, history, accessibility, stale data, expiry and five viewport widths passed.')
}finally{await b.close()}
