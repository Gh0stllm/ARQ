// Ephemeral Chromium, no extension. Never forward a signing method to an RPC.
const { chromium } = require('playwright-core')
const {getAddress,Interface} = require('ethers')
const assert=require('node:assert/strict')
const who=getAddress(process.env.TEST_EOA)
const box='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const rh='https://rpc.mainnet.chain.robinhood.com'
const arq='https://rpc.arq.fyi'
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM})
 try{
 const page=await browser.newPage()
 page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,370))})
 page.on('requestfailed',r=>console.log(r.url(),r.failure()?.errorText))
 page.on('pageerror',e=>console.log(e.message.slice(0,160)))
 page.on('response',r=>{if(r.status()>=400)console.log(r.url(),r.status())})
 page.setDefaultTimeout(24000)
 const requests=[]
 let allowed=false
 await page.exposeFunction('testProvider',async (id,method,params)=>{
  if(method==='eth_requestAccounts'||method==='eth_accounts')return [who]
  if(method==='eth_sendTransaction'){requests.push(params[0]);return 'stop'}
  if(method==='eth_call'&&params[0].data.startsWith('0xdd62ed3e'))return '0x'+(allowed?10n**18n:5981000000000n).toString(16).padStart(64,'0')
  if(method==='eth_estimateGas'&&params[0].to.toLowerCase()===box)return '0x20000'
  assert.ok(['eth_chainId','eth_getCode','eth_getBlockByNumber','eth_call','eth_getTransactionCount','eth_estimateGas','eth_gasPrice'].includes(method))
  const r=await page.request.post(id==='0x1237'?rh:arq,{data:{method,params,id:1,jsonrpc:'2.0'}})
  const j=await r.json()
  assert.ok(!j.error,j.error?.message)
  return j.result
 })
 await page.addInitScript(()=>{
  let chain='0x41525101'
  window.ethereum={isRabby:true,on(){},async request({method,params}){
   if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return}
   return window.testProvider(chain,method,params)
  }}
 })
 const origin=process.argv[2]
 await page.goto(origin+'/evm/')
 try{
 await page.click('#connect',{timeout:9000})
 await page.click('#switch')
 await page.waitForFunction(()=>!document.querySelector('#switch').disabled)
 if(!await page.locator('#fund').evaluate(e=>e.open))await page.click('#fund summary')
 const blockPath='**/evm/blocks/*'
 const stalled=async route=>{
  const response=await route.fetch()
  const row=await response.json()
  await route.fulfill({response,json:{...row,proposed_at_unix:Date.now()/1000-90}})
 }
 await page.route(blockPath,stalled)
 await page.click('#approve')
 await page.waitForFunction(()=>!document.querySelector('#approve').disabled)
 assert.match(await page.textContent('#status'),/waiting for a fresh block/)
 assert.equal(requests.length,0)
 await page.unroute(blockPath,stalled)
 console.log('Stopped before approval on a stale ARQ block.')
 await page.click('#approve')
 await page.waitForFunction(()=>!document.querySelector('#approve').disabled)
 const approval=requests.pop()
 assert.equal(approval.to.toLowerCase(),'0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
 const [target,requested]=new Interface(['function approve(address,uint256)']).decodeFunctionData('approve',approval.data)
 assert.equal(target.toLowerCase(),box)
 assert.equal(requested,10n**18n)
 assert.ok(BigInt(approval.gas)*BigInt(approval.gasPrice)<=10000000000000n)
 allowed=true
 await page.click('#deposit')
 await page.waitForFunction(()=>!document.querySelector('#deposit').disabled)
 assert.equal(requests.length,1)
 const tx=requests[0]
 assert.equal(tx.to.toLowerCase(),box)
 assert.equal(tx.from,who)
 assert.equal(tx.chainId,'0x1237')
 assert.ok(BigInt(tx.gas)*BigInt(tx.gasPrice)<=40000000000000n)
 const [v,d]=new Interface(['function deposit(uint256,bytes32)']).decodeFunctionData('deposit',tx.data)
 assert.equal(v,10n**18n)
 assert.equal(d,'0x4152512d45564d2d30303031'+who.slice(2).toLowerCase())
 console.log('Approval and deposit requests validated with simulated allowance and deposit gas. No signature requested from a real wallet.')
 await page.route('**/evm/rpc',async route=>{
  const q=route.request().postDataJSON()
  // The snapshot test covers the real
  // value transfer, while here we exercise the exact request and fee cap.
  if(q.method==='eth_estimateGas'){
   assert.equal(BigInt(q.params[0].value),10n**16n)
   return route.fulfill({json:{id:q.id,jsonrpc:'2.0',result:'0x5208'}})
  }
  if(q.method!=='eth_getBalance')return route.continue()
  return route.fulfill({json:{id:q.id,jsonrpc:'2.0',result:'0xde0b6b3a7640000'}})
 })
 if(!await page.locator('#send').evaluate(e=>e.open))await page.click('#send summary')
 await page.click('#transfer')
 await page.waitForFunction(()=>!document.querySelector('#transfer').disabled)
 assert.equal(requests.length,2)
 const pay=requests[1]
 assert.equal(pay.chainId,'0x41525101')
 assert.equal(pay.to,who)
 assert.equal(pay.from,who)
 assert.equal(BigInt(pay.value),10n**16n)
 assert.equal(BigInt(pay.gasPrice)*BigInt(pay.gas),21000n*10n**9n)
 console.log('Self-transfer request validated with mocked funds. No broadcast.')
 }finally{console.log(await page.innerText('#status'))}
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
