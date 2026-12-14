// Integration test with an isolated wallet, synthetic balances and no network access.
const {chromium}=require('playwright'),assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url'),path=require('node:path')
const origin=process.argv[2]||'https://bridge.arq.fyi'
const ext=path.resolve('GH0ST-Wallet')
const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
const box='da369b5a2109441e9d74d9e909c65d0a661ee609'
const addr='0x'+'55'.repeat(20)
;(async()=>{
const {receivingAddress,createReceivingKey}=await import(pathToFileURL(path.resolve(process.env.wallet,'src/arq-native.mjs')))
const key=createReceivingKey(),sender=receivingAddress(key)
const context=await chromium.launchPersistentContext('',{headless:true,channel:'chromium',args:['--disable-extensions-except='+ext,'--load-extension='+ext]})
const posts=[],receipts={}
let registered=false,paused=false
try{
context.setDefaultTimeout(7500)
context.on('page',p=>{p.on('pageerror',e=>console.error(e.message));p.on('console',m=>{if(p.url().startsWith('chrome-extension:'))console.log(m.text().slice(0,160))})})
await context.route('**/*',r=>{
 const req=r.request(),u=new URL(req.url()),s=u.pathname
 if(u.protocol==='chrome-extension:')return r.continue()
 const json=data=>r.fulfill({json:data})
 if(u.origin===origin&&['/','/app.js','/style.css'].includes(s))return r.fulfill({path:s==='/'?'site/index.html':'site'+s})
 if(s==='/rh'){
  const {method,params,id}=req.postDataJSON()
  return json({jsonrpc:'2.0',id,result:({eth_getCode:'0x6001',eth_chainId:'0x1237',eth_gasPrice:'0x10',eth_getBalance:'0xffffffffff',eth_blockNumber:'0x80',eth_call:'0xfffffffffffffffffffff'})[method]})
 }
 if(s==='/v1/status')return json({height:22,chain,category5_from_height:4,bridge_paused:paused})
 if(s.startsWith('/v1/blocks/'))return json({height:22,chain,seats:[0,1,2,3],profile:'ARQ_CAT5_BLOCK_V1',votes:4,proposed_at_unix:Date.now()/1000})
 if(s.endsWith('/status.json'))return json({at:Date.now(),height:22})
 if(s==='/v1/accounts/'+sender)return json({chain,address:sender,wrapped_escrow:box,height:22,registered,version:'0',wrapped_balance:'2000000000',nonce:registered?'1':'0'})
 if(s==='/v1/transactions'&&req.method()==='POST'){
  const buf=req.postDataBuffer()
  assert.equal(buf.length,registered?3481:5398)
  assert.equal(buf.subarray(34,66).toString('hex'),sender)
  if(registered)assert.equal(buf.subarray(135,155).toString('hex'),addr.slice(2).toLowerCase())
  const tx=require('crypto').createHash('sha3-256').update(buf).digest('hex')
  receipts[tx]={tx,chain,height:22,sender,asset:'wGH0ST',fee_asset:'wGH0ST',success:true,robinhood_escrow:'0x'+box,profile:'ARQ_CAT5_BLOCK_V1',seats:[0,1,2],action:registered?'wgh0st-burn':'wgh0st-register',amount:'1000000000',robinhood_recipient:addr}
  posts.push(buf[114]);registered=true
  return json({tx,success:'true'})
 }
 if(s.startsWith('/v1/transactions/'))return json(receipts[s.split('/').pop()])
 return r.fulfill({status:404})
})
const p=await context.newPage()
await p.addInitScript(a=>{
 window.ethereum={request:async({method})=>{
  if(method==='eth_accounts'||method==='eth_requestAccounts')return [window.testAddr||a]
  if(method==='eth_chainId')return '0x1237'
  throw Error('Unexpected wallet request')
 }}
},addr)
await p.goto(origin+'/')
await p.click('#connect');await p.click('#content button')
await p.waitForFunction(()=>!document.querySelector('#walletLine').hidden)
await p.click('#reverse')
async function confirm(trigger,change=false){
 const [popup]=await Promise.all([context.waitForEvent('page'),trigger()])
 await popup.waitForLoadState()
 assert.ok(popup.url().startsWith('chrome-extension://'))
 await popup.evaluate(bytes=>{window.showOpenFilePicker=async()=>[{getFile:async()=>new File([new Uint8Array(bytes)],'sample.arqkey')}]},Array.from(key))
 await popup.click('#choose')
 assert.equal(await popup.innerText('#origin'),origin+' · Mainnet')
 if(change==='pause')paused=true
 else if(change)await p.evaluate(()=>window.testAddr='0x1111111111111111111111111111111111111111')
 await popup.click('#accept')
 if(!popup.isClosed())await popup.waitForEvent('close')
}
await confirm(()=>p.click('#signer'))
await p.waitForFunction(()=>document.querySelector('#arq').value.length===64)
assert.equal(await p.inputValue('#arq'),sender)
await p.fill('#amount','1')
await confirm(()=>p.click('#submit'),true)
await p.waitForFunction(()=>document.querySelector('#message').textContent.includes('Wallet or network changed'))
assert.equal(posts.length,0);console.log('PASS account switch stopped broadcast')
await p.evaluate(()=>delete window.testAddr)
await p.click('#back')
await confirm(()=>p.click('#submit'),'pause')
await p.waitForFunction(()=>document.querySelector('#message').textContent.includes('Bridge maintenance'))
assert.equal(posts.length,0);console.log('PASS pause during review stopped both broadcasts')
paused=false
await p.click('#back')
await confirm(()=>p.click('#submit'))
await p.waitForFunction(()=>document.querySelector('#message').textContent.includes('relayer is checking'))
assert.deepEqual(posts,[8,10]);console.log('PASS direct wallet registration and withdrawal with one confirmation')
}finally{
 for(const p of context.pages())console.log(p.url().split('#')[0],(await p.locator('body').innerText({timeout:1000}).catch(()=>'' )).slice(-350))
 await context.close()
}
})().catch(e=>{console.error(e);process.exitCode=1})
