const {chromium}=require('playwright')
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const web='https://wallet.arq.fyi',signer='https://signer.arq.fyi'
const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f',escrow='832702ba2a6f584dd1fbb8c6659b766fb192a348'
const previous='https://gh0st-arq-signer.netlify.app'
const migration=process.argv.includes('--migration')
let before=migration
const live=process.argv.includes('--live')
const fresh=live||process.argv.includes('--fresh')
if(migration)assert(!fresh&&process.env.PRIOR_BUILDS,'Set PRIOR_BUILDS to a local directory containing wallet-before-domain and signer-before-domain')
let nonce='1',network=chain,registered=true
const recipient='2'.repeat(64)
const posts=[],errors=[]
;(async()=>{
 const b=await chromium.launch()
 try{
 const ctx=await b.newContext({viewport:{width:1240,height:870},acceptDownloads:true})
 ctx.setDefaultTimeout(live ? 35000 : 10500)
 ctx.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error'&&m.text().includes('Security Policy'))errors.push(m.text().slice(0,130))})
 })
 await ctx.route('**/*',r=>{
  const req=r.request(),u=new URL(req.url()),s=u.pathname
  if(req.method()!=='GET'){
   if(u.origin===signer&&s==='/v1/transactions'&&req.method()==='POST'){
    const data=req.postDataBuffer()
    posts.push(data)
    return r.fulfill({json:{chain,height:541,success:true,tx:crypto.createHash('sha3-256').update(data).digest('hex')}})
   }
   errors.push('unexpected method');return r.abort()
  }
  if(![web,signer,...(migration?[previous]:[])].includes(u.origin)){errors.push('unexpected request');return r.abort()}
  if(s==='/v1/status')return r.fulfill({json:{chain,height:540}})
  if(s==='/v1/blocks/91002/finality/certificate.bin')return r.fulfill({path:process.env.ARQ_TEST_CERT})
  if(s.startsWith('/v1/accounts/'))return r.fulfill({json:{chain:network,height:91002,root:'78514133fa91c69cf90a1a889cca6ba6e0abb28e2a399e7ad1eba4840ad2c45d',address:s.split('/').pop(),version:'0',nonce,registered,wrapped_escrow:'da369b5a2109441e9d74d9e909c65d0a661ee609',wrapped_balance:'998877',instant_escrow:escrow,balance:'280000000000',instant_balance:'250000000000'}})
  if(live)return r.continue()
  const dir=before?process.env.PRIOR_BUILDS+'/'+(u.origin===web?'wallet':'signer')+'-before-domain':(u.origin===web?'dist':'signer/dist')
  const headers=Object.fromEntries(fs.readFileSync(dir+'/_headers','utf8').split('\n').filter(x=>x.startsWith('  ')&&!x.includes('Content-Disposition')).map(x=>{const i=x.indexOf(': ');return [x.slice(2,i),x.slice(i+2)]}))
  const path=dir+(s==='/'?'/index.html':s)
  return fs.existsSync(path)?r.fulfill({path,headers}):r.abort()
 })
 // Chromium's virtual PRF lives only on a single CDP target. In local payment
 // tests keep that signer window alive and navigate it between operations.
 // Live checks always exercise unmodified popups and a fresh authenticator.
 if(!fresh)await ctx.addInitScript(()=>{
  if(['https://signer.arq.fyi','https://gh0st-arq-signer.netlify.app'].includes(location.origin))window.close=()=>{}
  if(location.origin==='https://wallet.arq.fyi'){
   const create=window.open.bind(window)
   window.open=(url,target,opts)=>create(url,'arq-virtual-device',opts)
  }
 })
 const p=await ctx.newPage()
 let pop,lastCred,cdp,auth,backup,address,code
 const btn=(page,label)=>page.getByRole('button',{name:label,exact:true}).click()
 async function session(button,target=before?previous:signer){
  if(!fresh&&pop&&!pop.isClosed()){
   await Promise.all([pop.waitForEvent('domcontentloaded'),button()])
   assert.equal(pop.url(),target+'/')
   return
  }
  ;[pop]=await Promise.all([p.waitForEvent('popup'),button()])
  await pop.waitForURL(target+'/')
  cdp=await ctx.newCDPSession(pop)
  await cdp.send('WebAuthn.enable')
  auth=(await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,hasPrf:true}})).authenticatorId

 }
 async function expect(title){
  await pop.waitForFunction(t=>document.querySelector('h1').textContent===t||document.querySelector('#status').textContent.length,title)
  const e=await pop.innerText('#status')
  if(e)throw Error(e.slice(0,155))
  assert.equal(await pop.innerText('h1'),title)
 }
 async function remember(){
  console.log('PRF passkey created on virtual authenticator')
 }
 const fillKit=async data=>{
  await pop.setInputFiles('input[type=file]',{name:'test.json',mimeType:'application/json',buffer:Buffer.from(data)})
  await pop.fill('input[type=password]',code)
 }
 async function connected(){
  await p.waitForSelector('#dashboard:visible')
  await p.waitForFunction(()=>document.querySelector('#kind').textContent==='Passkey wallet')
  assert.equal(await p.locator('input[type=password],input[type=file]').count(),0)
  assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0)
 }
 await p.goto(web+'/')
 if(process.env.SHOTS){await p.waitForTimeout(1200);await p.screenshot({path:process.env.SHOTS+'/login.png'});await p.setViewportSize({width:390,height:840});await p.waitForTimeout(500);await p.screenshot({path:process.env.SHOTS+'/login-phone.png'});await p.setViewportSize({width:1240,height:870})}
 await session(()=>p.click('#passkey'))
 await expect('Make it yours')
 await btn(pop,'Create wallet');await expect('Confirm your passkey')
 await btn(pop,'Verify passkey');await expect('Keep these apart')
 await remember()
 code=await pop.innerText('#recovery-code')
 assert.match(code,/^[0-9a-f]{64}$/)
 const [d]=await Promise.all([pop.waitForEvent('download'),pop.locator('a[download]').click()])
 backup=fs.readFileSync(await d.path(),'utf8')
 address=JSON.parse(backup).address
 assert(!backup.includes(code))
 assert.equal(await pop.evaluate(()=>localStorage.length),0)
 await btn(pop,'I saved both · Check backup')
 await fillKit(backup)
 await pop.fill('input[type=password]','0'.repeat(64))
 await btn(pop,'Verify and open wallet')
 await pop.waitForFunction(()=>document.querySelector('#status').textContent.includes('Could not unlock'))
 assert.equal(await pop.evaluate(()=>localStorage.length),0)
 await fillKit(backup)
 await btn(pop,'Verify and open wallet');await connected()
 console.log('Generated new account, wrong recovery code rejected, encrypted backup reopened and address shared')
 assert.equal(posts.length,0)
 if(migration){
  before=false
  await p.reload()
  await p.click('#backupHelp')
  await session(()=>btn(p,'Open previous wallet ↗'),previous)
  await expect('Open your wallet')
  assert.equal(await pop.innerText('.origin'),new URL(previous).hostname)
  assert.equal(await pop.getByText('Create wallet').count(),0)
  await pop.locator('button').filter({hasText:'Unlock '}).click()
  await expect('Connect this wallet?')
  assert.equal(await pop.innerText('code'),address)
  await btn(pop,'Connect wallet');await connected()
  await session(()=>btn(p,'Wallet activity & recovery ↗'),previous)
  await expect('Wallet & recovery')
  await btn(pop,'Make a new recovery kit')
  await expect('Keep these apart')
  code=await pop.innerText('#recovery-code')
  const [kit]=await Promise.all([pop.waitForEvent('download'),pop.locator('a[download]').click()])
  backup=fs.readFileSync(await kit.path(),'utf8')
  assert.equal(JSON.parse(backup).address,address)
  await btn(pop,'I saved both · Check backup')
  await fillKit(backup);await btn(pop,'Verify and open wallet')
  await p.waitForSelector('#modal',{state:'hidden'})
  await pop.close()
  console.log('Previous Netlify passkey unlocked and exported an encrypted kit after the upgrade.')
 }else if(!fresh){
 await Promise.all([p.waitForEvent('load'),btn(p,'Lock wallet')])
 await session(()=>p.click('#passkey'))
 await expect('Open your wallet')
 await pop.locator('button').filter({hasText:'Unlock '}).click()
 await expect('Connect this wallet?')
 assert.equal(await pop.innerText('code'),address)
 await btn(pop,'Connect wallet');await connected()
 console.log('Passkey unlocked local account')
 async function pay(){
  await p.click('#prepare');await p.fill('#recipient',recipient);await p.fill('#amount','1.000000001')
  await session(()=>p.click('#submit'))
 }
 await pay()
 await expect('Review transfer')
 assert((await pop.innerText('#fields')).includes(recipient))
 nonce='2'
 await btn(pop,'Sign and send')
 await pop.waitForFunction(()=>document.querySelector('#status').textContent.length)
 assert.match(await pop.innerText('#status'),/changed|expired/)
 assert.equal(posts.length,0)
 await pop.click('#cancel');await p.waitForSelector('#modal',{state:'hidden'})
 await pay();await expect('Review transfer');await btn(pop,'Sign and send')
 await expect('Submission received')
 assert.equal(posts.length,1)
 const wire=posts[0]
 assert.equal(wire[114],9);assert.equal(wire.readBigUInt64LE(167),1000000001n)
 assert.equal(wire.subarray(34,66).toString('hex'),address)
 assert.equal(wire.subarray(135,167).toString('hex'),recipient)
 assert.equal(wire.subarray(115,135).toString('hex'),escrow)
 await btn(pop,'Return to wallet');await p.waitForSelector('#modal',{state:'hidden'})
 console.log('Stale nonce blocked. ML-DSA-65 payment matched sender, recipient, escrow and amount. POST intercepted.')
 await pay();await expect('Request unavailable')
 assert.match(await pop.innerText('#fields'),/nonce/)
 await pop.evaluate(()=>localStorage.clear())
 await pop.click('#cancel');await p.waitForSelector('#modal',{state:'hidden'})
 await pop.close()
 }else{
  const clean=await ctx.newPage();await clean.goto(signer+'/');await clean.evaluate(()=>localStorage.clear());await clean.close()
 }
 await Promise.all([p.waitForEvent('load'),btn(p,'Lock wallet')]);lastCred=undefined
 await session(()=>p.click('#passkey'))
 await expect('Make it yours')
 assert.equal(await pop.innerText('.origin'),new URL(signer).hostname)
 await btn(pop,'Restore encrypted backup')
 await fillKit(backup);await btn(pop,'Check backup');await expect('Check this address')
 assert.equal(await pop.innerText('code'),address)
 await btn(pop,'Set up a new passkey');await expect('Confirm your passkey');await btn(pop,'Verify passkey')
 await connected()
 assert.equal(await p.getAttribute('#historyLink','href'),'https://explorer.arq.fyi/#address/'+address)
 assert.deepEqual(errors,[])
 console.log('Recovered original address on signer.arq.fyi with a new passkey. No real account or broadcast.')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,420),e.stack?.split('\n').filter(l=>l.includes('web-vault.cjs')).slice(-2));process.exitCode=1})
