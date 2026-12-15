// Local builds, mocked wallet state, no signing material. All requests intercepted.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {factory,market,funded} from '../compile.mjs'
import {factoryAddress,lumaAddress} from '../release.mjs'
import {id,toBeHex,toQuantity,ZeroAddress} from 'ethers'
const {chromium}=createRequire(import.meta.url)('playwright')
const launch=resolve(process.argv[2],'launch'),signer=resolve(process.argv[3])
const csp=readFileSync(signer+'/_headers','utf8').match(/Content-Security-Policy: (.*)/)[1]
import {issuer,predicted,seed} from '../luma-config.mjs'
const account=issuer
const b=await chromium.launch()
try{
 const p=await b.newPage({viewport:{width:340,height:820}})
 let kind='protected',balance=2000000n,nonce=3,gas=917882n,writes=0
 const errors=[]
 p.on('pageerror',err=>errors.push(err.message))
 p.setDefaultTimeout(7500)
 const reply=({method,params,id:requestId})=>{
  const isMarket=params[0]?.to===lumaAddress
  const abi=params[0]?.to===predicted?funded.abi:isMarket?market.abi:factory.abi
  let result
  if(method==='eth_getCode')result=params[0]===factoryAddress?factory.runtime:params[0]===lumaAddress?market.runtime:params[0]===predicted?funded.runtime:'0x'
  else if(method==='eth_call'){
   const {to,data}=params[0]
   if(to.endsWith('00fb'))result=toBeHex(kind==='protected'&&BigInt(data)!==0n?1:0,32)
   else{
    const {name,args}=abi.parseTransaction({data})
    const value={name:'Luma',symbol:'LUMA',count:1,markets:lumaAddress,marketOf:args.at(0)===id('LUMA')?lumaAddress:ZeroAddress,
     predecessor:lumaAddress,initialReserve:seed,totalSupply:10n**18n,reserve:to===predicted?seed:0,balanceOf:10n**18n}[name]
    result=abi.encodeFunctionResult(name,[value])
   }
  }else{
   if(method.includes('send'))writes++
   result={eth_chainId:'0x41525101',eth_gasPrice:'0x3b9aca00',eth_blockNumber:'0x18abc',eth_getTransactionCount:toQuantity(params[0]===predicted?0:nonce),
    eth_getBalance:toQuantity(balance*1000000000n),arq_accountPolicy:kind,eth_getLogs:[],eth_estimateGas:toQuantity(gas)}[method]
   assert.notEqual(result,undefined)
  }
  return {id:requestId,result,jsonrpc:'2.0'}
 }
 await p.route('**/*',r=>{
  const url=new URL(r.request().url())
  if(url.hostname==='rpc.arq.fyi'||url.pathname==='/protected/rpc'){
   const q=r.request().postDataJSON()
   return r.fulfill({json:Array.isArray(q)?q.map(reply):reply(q),headers:{'access-control-allow-origin':'*'}})
  }
  if(!['launch.arq.fyi','signer.arq.fyi'].includes(url.hostname))return r.abort()
  const wallet=url.hostname==='signer.arq.fyi'
  return r.fulfill({path:(wallet?signer:launch)+url.pathname+(url.pathname.endsWith('/')?'index.html':''),
   headers:wallet?{'content-security-policy':csp}:{}})
 })
 await p.addInitScript(a=>{if(location.hostname==='signer.arq.fyi')localStorage.setItem('gh0st.protected.v1',JSON.stringify({account:a,cipher:'unused'}))},account)
 balance=10000001562961n
 await p.goto('https://signer.arq.fyi/protected/#action=seedLuma')
 await p.getByText(/LUMA V2 has launched/).waitFor()
 assert.equal(await p.getByText('Review permanent LUMA seed').count(),0)
 assert.equal(await p.locator('#panel a').getAttribute('href'),'https://dex.arq.fyi/#'+predicted)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.equal(writes,0)
 balance=2000000n
 await p.goto('https://launch.arq.fyi/#launch')
 await p.fill('#name','Luma')
 await p.getByText('LUMA is taken.',{exact:false}).waitFor()
 await p.fill('#name','Aurora')
 assert.equal(await p.inputValue('#symbol'),'AURORA')
 await p.fill('#symbol','aur')
 await p.getByText('AUR is available').waitFor()
 await p.click('#launch .action')
 const review=p.getByText('Sign and launch AUR with passkey')
 await review.waitFor()
 assert.match(await p.innerText('#panel'),/Max fee 0.00101467 wGH0ST/)
 assert.equal(await p.locator('#panel .primary').count(),1)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await p.getByText('Edit token').click()
 await p.waitForURL('https://launch.arq.fyi/#launch')
 assert.equal(await p.inputValue('#name'),'Aurora')
 assert.equal(await p.inputValue('#symbol'),'AUR')
 balance=362961n
 await p.click('#launch .action')
 await p.getByText('Add 0.000737039 wGH0ST').waitFor()
 kind='standard';nonce=0;balance=0n
 await p.reload()
 await p.getByText('Add 0.00008 wGH0ST').waitFor()
 balance=80000n
 await p.getByText('Check funding and continue').click()
 await p.getByText(/Permanently require both/).waitFor()
 assert.equal(await review.count(),0)
 kind='protected';nonce=1;balance=2000000n;gas=1100000n
 await p.reload()
 await p.getByText(/Launch fee exceeds/).waitFor()
 assert.equal(await review.count(),0)
 gas=917882n
 await p.getByText('Check again').click()
 await review.waitFor()
 await p.getByText('Cancel',{exact:true}).click()
 await p.getByText('Refresh account').waitFor()
 assert(!p.url().includes('#'))
 assert.deepEqual(errors,[])
 assert.equal(writes,0)
 console.log('Direct launch, editable ticker, draft return, funding, enrollment, fee cap and cancellation passed. No signatures or broadcasts.')
}finally{await b.close()}
