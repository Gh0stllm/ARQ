const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const url=process.argv[2]||'https://bridge.arq.fyi/'
;(async()=>{
 const browser=await chromium.launch()
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>{
   if(r.request().method()==='GET')return r.continue()
   errors.push('Unexpected network write');return r.abort()
  })
  await p.addInitScript(()=>{
   window.calls=[]
   window.ethereum={request(){window.calls.push('wrong provider')}}
   const rabby={isRabby:true,async request({method,params}){
    window.calls.push({method,params:params||[]})
    if(method==='eth_chainId')return window.active?'0x41525101':'0x1237'
    if(method!=='wallet_addEthereumChain')throw Error('Unexpected request')
    if(window.failure)throw {code:window.failure}
    await new Promise(resolve=>{window.approveMock=resolve})
    window.active=true
    return null
   }}
   window.announce=()=>window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:{info:{rdns:'io.rabby'},provider:rabby}}))
  })
  await p.goto(url)
  const btn=p.getByRole('button',{name:'Add ARQ to Rabby'})
  const notice=p.locator('#networkStatus')
  await p.fill('#amount','1.005')
  await btn.click()
  assert.match(await notice.innerText(),/1095913729/)
  assert.deepEqual(await p.evaluate(()=>window.calls),[])
  await p.evaluate(()=>{window.announce();window.failure=4001})
  await btn.click()
  assert.match(await notice.innerText(),/cancelled/)
  await p.evaluate(()=>{window.failure=-32002})
  await btn.click()
  assert.match(await notice.innerText(),/already open/)
  await p.evaluate(()=>{window.failure=0;window.calls=[]})
  await btn.click()
  await p.waitForFunction(()=>window.approveMock!==undefined)
  assert(await btn.isDisabled())
  assert(await p.isDisabled('#go'))
  await p.fill('#amount','2')
  assert(await p.isDisabled('#go'))
  await p.evaluate(()=>window.approveMock())
  await p.waitForFunction(()=>!document.querySelector('#addRabby').disabled)
  assert.match(await notice.innerText(),/is active/)
  await btn.click()
  assert.match(await notice.innerText(),/already active/)
  const calls=await p.evaluate(()=>window.calls)
  assert.deepEqual(calls.map(c=>c.method),['eth_chainId','wallet_addEthereumChain','eth_chainId','eth_chainId'])
  assert.deepEqual(calls[1].params,[{chainId:'0x41525101',chainName:'ARQ EVM',nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},rpcUrls:['https://rpc.arq.fyi'],blockExplorerUrls:['https://explorer.arq.fyi']}])
  assert.equal(await p.inputValue('#amount'),'2')
  assert.equal(await p.innerText('#go'),'Connect wallet')
  assert(await p.isEnabled('#go'))
  for(const width of [320,375,390,768,1280]){
   await p.setViewportSize({width,height:844})
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),width)
   assert(await btn.isVisible())
  }
  assert.deepEqual(errors,[])
  console.log('Rabby-only network request, exact settings, cancellation, missing extension, duplicate and active cases, layout and no transaction requests passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
