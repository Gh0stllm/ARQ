import {create,recover,unlock,protect} from './vault.mjs'
import {check,reg} from './keys.mjs'
import {chain} from '../../epoch-certificate.mjs'
import {fetchCertificate,certify} from '../../wallet/certificates.mjs'
import {sha3_256} from '@noble/hashes/sha3.js'
import {id as symbolHash,ZeroAddress,hexlify,getAddress,getCreateAddress,keccak256,toBeHex,zeroPadValue} from 'ethers'
import {seedReview,preflight,verifySeed} from '../funded.mjs'
import {fundedAddress,issuer} from '../luma-config.mjs'
import {lumaAddress} from '../release.mjs'
import {factory,market,funded} from '../compile.mjs'
import {prepare} from '../prepare.mjs'
import {activation,factoryAddress,expectedFactory} from '../release.mjs'
import {format,unit,parse,validate,supply} from '../web/math.mjs'
const storage='gh0st.protected.v1',pending=storage+'.pending',last=storage+'.receipt'
const read=k=>JSON.parse(localStorage.getItem(k)||'null')
const panel=document.querySelector('#panel'),status=document.querySelector('#status')
const title=document.querySelector('h1')
const start=()=>{panel.replaceChildren();status.textContent='';title.textContent='Protected account'}
const link=(label,url)=>{
 const a=add('a',label)
 a.href=url
 return a
}
const launchIntent=()=>{
 const q=new URLSearchParams(location.hash.slice(1))
 if(q.get('action')!=='launch')return null
 const req=intent()
 validate(req.name,req.ticker)
 return req
}
function edit(req){
 link('Edit token','https://launch.arq.fyi/#'+new URLSearchParams({edit:'launch',name:req.name,ticker:req.ticker}))
}
function launchTitle(req){
 title.textContent=req.name+' / '+req.ticker
}
function clearRequest(){
 history.replaceState(null,'',location.pathname)
}
function add(tag,content){
 const el=document.createElement(tag)
 el.textContent=content
 panel.append(el)
 return el
}
const note=s=>add('p',s)
function control(label,fn,primary=false){
 const el=add('button',label)
 if(primary)el.className='primary'
 el.onclick=async()=>{
  const buttons=[...panel.querySelectorAll('button')]
  buttons.forEach(b=>b.disabled=true)
  status.textContent='Working locally…'
  try{await fn();if(status.textContent==='Working locally…')status.textContent=''}
  catch(e){
   status.textContent=e.name==='NotAllowedError'?'Passkey cancelled or unsupported.':e.name==='OperationError'?'Unable to unlock. Check the key and file.':e.message?.length<155?e.message:'Operation failed. Check your device.'
   if(read(pending))status.textContent+=' Check the saved transaction before trying again.'
  }finally{buttons.forEach(b=>b.disabled=false)}
 }
}
const exclusive=fn=>navigator.locks.request(storage,{ifAvailable:true},lock=>{
 check(lock,'Close the other GH0ST signing window first.')
 return fn()
})
function setup(){
 start()
 const req=launchIntent()
 if(req){launchTitle(req);note('First launch · Set up your wallet once. Your draft stays in this tab.')}
 note('Create a separate ARQ EVM account. Use a passkey with PRF support on this device. Keep your existing Rabby account for the bridge.')
 note('You’ll need both the recovery file and its separate key if you lose access. Anyone with both can spend your funds. Never send either to anyone.')
 control('Create with a passkey',async()=>{
  check(!read(storage),'An account already exists.')
  recovery(await create())
 },true)
 control('Restore from a recovery file',()=>recovery(null))
 if(req)edit(req)
}
function recovery(created){
 start()
 if(created){
  note('Save the encrypted file offline. Store this recovery key separately in your password manager. The key disappears when you continue.')
  const code=add('code',created.code)
  control('Download encrypted file',()=>{
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([JSON.stringify(created.kit)],{type:'application/json'}))
   a.download='GH0ST-protected-'+created.kit.account.slice(-6)+'.json'
   a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  },true)
  control('I saved both separately',()=>{code.textContent='';created.code=null;verify(created.v)})
 }else verify(null)
}
function verify(original){
 start()
 note('Choose your encrypted recovery file and enter its separate key. This check runs on this device.')
 const file=add('input','');file.type='file';file.accept='.json';file.setAttribute('aria-label','Recovery file')
 const key=add('input','');key.type='password';key.placeholder='64-character recovery key';key.autocomplete='off';key.maxLength=64
 control(original?'Verify backup':'Restore with a new passkey',()=>exclusive(async()=>{
  check(!read(storage)&&!read(pending),'Account or pending transaction found. Reload the page.')
  const f=file.files[0]
  check(f&&f.size<4096,'Select your recovery file.')
  const kit=JSON.parse(await f.text()),code=key.value.trim()
  key.value=''
  if(original)check(original.account===kit.account&&original.publicKeyHash===kit.publicKeyHash,'Wrong backup file.')
  const vault=await recover(kit,code,(seed,hash)=>original||protect(seed,hash))
  check(!read(storage),'Another account already exists.')
  localStorage.setItem(storage,JSON.stringify(vault))
  check(read(storage).cipher===vault.cipher,'Storage unavailable.')
  await dashboard()
 }),true)
 control('Cancel setup',setup)
}
let id=0
async function rpc(method,params=[]){
 const n=++id
 const r=await fetch('/protected/rpc',{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(30000),body:JSON.stringify({method,params,id:n,jsonrpc:'2.0'})})
 check(r.ok,'ARQ RPC unavailable.')
 const msg=await r.json()
 check(msg.id===n&&!msg.error&&Object.hasOwn(msg,'result'),'Unable to verify with ARQ. Refresh the account.')
 return msg.result
}
const policy='0x41525101000000000000000000000000000000fb'
async function snapshot(account){
 const [network,gas,height,nonce,balance,kind,code,flag]=await Promise.all([
  rpc('eth_chainId'),rpc('eth_gasPrice'),rpc('eth_blockNumber'),rpc('eth_getTransactionCount',[account,'latest']),
  rpc('eth_getBalance',[account,'latest']),rpc('arq_accountPolicy',[account]),rpc('eth_getCode',[account,'latest']),
  rpc('eth_call',[{to:policy,data:zeroPadValue(account,32)},'latest'])])
 check(BigInt(network)===0x41525101n&&BigInt(gas)===unit&&code==='0x','Check network and wallet code.')
 check(['protected','standard'].includes(kind),'Unknown account type.')
 const active=BigInt(height)>=BigInt(activation)
 if(active)check(flag===toBeHex(kind==='protected'?1:0,32),'Validator policy mismatch.')
 const seq=Number(BigInt(nonce))
 check(Number.isSafeInteger(seq)&&seq>=0,'Invalid nonce.')
 return {kind,active,nonce:seq,balance:BigInt(balance),height:BigInt(height)}
}
function intent(){
 const q=new URLSearchParams(location.hash.slice(1)),action=q.get('action')
 if(!action)return null
 check(factoryAddress&&['launch','buy','sell'].includes(action),'Market requests are closed.')
 const req={action,factory:factoryAddress,ticker:q.get('ticker')||''}
 if(action==='launch')req.name=q.get('name')||''
 else Object.assign(req,{amount:parse(q.get('amount')||''),market:getAddress(q.get('market')),slippageBps:q.get('bps')||'50',floor:BigInt(q.get('floor')||0)})
 return req
}
function fund(req,from,s,budget){
 start()
 launchTitle(req)
 const enroll=s.kind==='standard'
 note(enroll?'First launch · Fund enrollment':'Add wGH0ST for the launch fee')
 const difference=budget-s.balance/unit
 check(difference>0n,'Refresh your account to review.')
 const amount=format(difference)
 note('Balance '+format(s.balance/unit)+' wGH0ST\n'+(enroll?'Enrollment':'Launch')+' fee budget '+format(budget)+' wGH0ST')
 add('h2','Add '+amount+' wGH0ST')
 note('Send from your ARQ EVM account to this address on ARQ only. Keep gas for the transfer in your sending wallet.')
 add('code',from)
 if(enroll)note('Send only the enrollment amount until protection is confirmed.')
 control('Copy ARQ address',async()=>{await navigator.clipboard.writeText(from);status.textContent='Address copied. Check the full address before sending.'})
 control('Copy amount',async()=>{await navigator.clipboard.writeText(amount);status.textContent='Amount copied.'})
 control('Check funding and continue',dashboard,true)
 note('Starting with GH0ST on Robinhood? Bridge to your regular wallet first, then send wGH0ST on ARQ. Never bridge directly to this protected account.')
 const bridge=link('Open bridge ↗','https://bridge.arq.fyi/')
 bridge.target='_blank';bridge.rel='noopener noreferrer'
 edit(req)
}
async function launchReview(v,req,from){
 start()
 launchTitle(req)
 note('Checking your account and the launch fee…')
 let s
 try{
  s=await snapshot(from)
  check(s.active&&!read(pending),'Check account protection and pending transactions.')
  check(keccak256(await rpc('eth_getCode',[factoryAddress,'latest']))===factory.hash,'Unexpected Launchpad contract.')
  const count=await rpc('eth_call',[{to:factoryAddress,data:factory.abi.encodeFunctionData('count')},'latest'])
  check(factory.abi.decodeFunctionResult('count',count)[0]<8n,'All eight markets are in use.')
  const mapped=await rpc('eth_call',[{to:factoryAddress,data:factory.abi.encodeFunctionData('marketOf',[symbolHash(req.ticker)])},'latest'])
  check(factory.abi.decodeFunctionResult('marketOf',mapped)[0]===ZeroAddress,'Ticker taken. Edit your token to choose another.')
  if(s.kind==='standard'){
   check(s.nonce===0,'This account cannot enroll. Check your wallet before funding.')
   if(s.balance<80000n*unit)return fund(req,from,s,80000n)
   return await review(v,{action:'enroll',draft:req})
  }
  if(s.balance===0n)return fund(req,from,s,1100000n)
  await review(v,req)
 }catch(e){
  if(s?.kind==='protected'&&s.balance<1100000n*unit&&e.message==='Insufficient wGH0ST')return fund(req,from,s,1100000n)
  start()
  launchTitle(req)
  note(e.message?.length<140?e.message:'Unable to verify your launch.')
  control('Check again',dashboard,true)
  edit(req)
 }
}
async function dashboard(){
 start()
 const v=read(storage)
 if(!v)return setup()
 const from=getAddress(v.account)
 note('Recovery verified · ARQ EVM only')
 add('code',from)
 const saved=read(pending)
 if(saved){
  note('Submission recorded. Wait for the signed block before sending again.')
  add('code',saved.hash)
  control('Verify transaction',()=>exclusive(()=>settle(saved)),true)
  return
 }
 const launch=launchIntent()
 if(launch)return launchReview(v,launch,from)
 const r=read(last)
 if(r){note('Certified inclusion · Block '+r.height+' · '+r.votes+' signatures\nRPC result · '+r.status);add('code',r.hash);if(r.address)add('code',r.address)}
 control('Refresh account',dashboard)
 const s=await snapshot(from)
 note(format(s.balance/unit)+' wGH0ST · Block '+s.height)
 if(!s.active){note('The validator policy check starts at block '+activation+'.');return}
 if(s.kind==='standard'){
  note('Enrollment pending. Send only the enrollment fee budget from your ARQ EVM wallet. This account has standard protection until enrollment confirms. Never bridge directly to it.')
  if(s.balance>=80000n*unit&&s.nonce===0)control('Review permanent enrollment',()=>review(v,{action:'enroll'}),true)
  return
 }
 note('Enrolled · ML-DSA-87 + SLH-DSA-SHAKE-256s')
 if(!factoryAddress&&s.nonce===1&&getCreateAddress({from,nonce:1})===expectedFactory)control('Review Launchpad deployment',()=>review(v,{action:'deploy'}))
 if(location.hash==='#action=seedLuma'){
  if(fundedAddress){
   note('LUMA V2 has launched. The permanent seed is complete.')
   add('code',fundedAddress)
   link('Open LUMA V2 on DEX ↗','https://dex.arq.fyi/#'+fundedAddress)
   control('Return to wallet',()=>{clearRequest();return dashboard()})
   return
  }
  check(s.nonce===3&&from===issuer,'LUMA deployment unavailable for this account.')
  control('Review permanent LUMA seed',()=>review(v,{action:'seedLuma'}),true)
  return
 }
 const req=intent()
 if(req)control('Review '+req.action+' · '+req.ticker,()=>review(v,req),true)
 control('Send wGH0ST to an ARQ EVM account',()=>transfer(v))
}
function transfer(v){
 start()
 note('Send only on ARQ EVM. For bridging, use your own standard account on ARQ first.')
 const to=add('input','');to.placeholder='0x recipient on ARQ EVM'
 const amount=add('input','');amount.placeholder='Amount in wGH0ST';amount.inputMode='decimal'
 control('Review transfer',()=>review(v,{action:'transfer',to:getAddress(to.value.trim()),amount:parse(amount.value)}),true)
 control('Cancel',dashboard)
}
async function review(v,req){
 const from=getAddress(v.account),s=await snapshot(from),action=req.action
 check(s.active&&!read(pending),'Check network activation and pending transactions.')
 const enrollment=action==='enroll'
 check(enrollment?s.kind==='standard'&&s.nonce===0:s.kind==='protected','Account policy changed.')
 let result
 const seeding=action==='seedLuma'
 if(seeding)result=await seedReview(rpc,from)
 else if(enrollment||action==='transfer'){
  const to=enrollment?reg:req.to,value=enrollment?0n:req.amount*unit,gasLimit=enrollment?80000n:21000n
  if(!enrollment){
   check(value>0n&&to!==from&&!/^0x41525101/i.test(to)&&BigInt(to)>65535n,'Invalid transfer.')
   check(await rpc('eth_getCode',[to,'latest'])==='0x','Use a wallet address without code.')
  }
  result={transaction:{type:0,chainId:0x41525101,from,nonce:s.nonce,gasPrice:unit,gasLimit,to,value,data:'0x'},maxFee:gasLimit*unit}
 }else{
  check(action!=='deploy'||(!factoryAddress&&s.nonce===1&&getCreateAddress({from,nonce:1})===expectedFactory),'Deployment unavailable.')
  result=await prepare(rpc,from,req)
 }
 const {transaction:tx,maxFee,deadline,minimum,output}=result
 check(s.balance>=maxFee+tx.value,'Insufficient wGH0ST for amount and gas.')
 if(action==='launch')check(maxFee<=1100000n*unit,'Launch fee exceeds 0.0011 wGH0ST.')
 if(action==='deploy')check(maxFee<=1700000n*unit&&await rpc('eth_getCode',[expectedFactory,'latest'])==='0x'&&BigInt(await rpc('eth_getTransactionCount',[expectedFactory,'latest']))===0n,'Deployment terms changed.')
 const address=(action==='deploy'||seeding)?getCreateAddress({from,nonce:tx.nonce}):null
 start()
 const launching=action==='launch'
 if(launching){
  launchTitle(req)
  note('2 / 2  ·  Review launch on ARQ')
  note('1 billion tokens in the pool · You receive 0\nNo starting deposit · 0.30% trading fee\n10 wGH0ST reserve cap · 1,000 virtual wGH0ST for pricing only. Residual fees stay locked.')
  add('h2','Max fee '+format(maxFee/unit)+' wGH0ST')
 }else if(seeding){
  add('h2','Permanently seed LUMA')
  note('10,000 wGH0ST · No refund or owner withdrawal. You receive no tokens or LP shares.')
  note('All 1 billion LUMA enter the pool. Trading opens immediately at 10 wGH0ST per million before fees. No reserve cap. Pool fee 0.30%.')
  note('The legacy contract remains callable at')
  add('code',lumaAddress)
  note('New token and pool')
  add('code',address)
  note('Expected runtime hash')
  add('code',funded.hash)
 }else if(req.draft){
  launchTitle(req.draft)
  note('First launch · Enroll this wallet once. You will review the token separately.')
 }else add('h2','Review · '+action)
 note('ARQ EVM · Account')
 add('code',from)
 if(enrollment){note('Permanently require both post-quantum signatures for this account. Standard Rabby signing will no longer work for it.');add('code',v.publicKeyHash)}
 if(action==='deploy'){note('Create the fixed Launchpad contract at');add('code',address);note('Expected runtime hash');add('code',factory.hash)}
 if(tx.to){note('Destination');add('code',tx.to)}
 if(action==='deploy')note('Limited release · 8 markets · 10 wGH0ST reserve limit each\n1 billion tokens per market · Zero creator allocation\n0.30% trading fee · 1,000 virtual wGH0ST for pricing only. Residual fees stay locked.')
 if(minimum&&tx.to===fundedAddress)note('LUMA V2 · Funded pool · No reserve cap')
 if(minimum){
  const buy=action==='buy',asset=buy?req.ticker:'wGH0ST'
  note('Pay '+format(req.amount)+' '+(buy?'wGH0ST':req.ticker)+'\nQuoted '+format(output)+' '+asset+'\nMinimum '+format(minimum)+' '+asset+' · '+(Number(req.slippageBps)/100).toFixed(2)+'% tolerance')
 }
 if(launching)note('Value 0 wGH0ST · Nonce '+tx.nonce+' · Valid through block '+deadline)
 else note('Value '+format(tx.value/unit)+' wGH0ST\nMaximum fee '+format(maxFee/unit)+' wGH0ST\nNonce '+tx.nonce+(deadline?' · Valid through block '+deadline:''))
 control(seeding?'Sign and seed 10,000 wGH0ST':launching?'Sign and launch '+req.ticker+' with passkey':'Sign and submit with passkey',()=>exclusive(async()=>{
  check(!read(pending)&&read(storage).cipher===v.cipher,'Account changed or submission pending.')
  status.textContent='Verifying your passkey and preparing both signatures…'
  const signed=await unlock(v,async k=>{
   check(k.account===from,'Check your account.')
   return k.sign({...tx,nonce:Number(tx.nonce),data:enrollment?k.data:tx.data})
  })
  if(seeding)await preflight(rpc,from)
  const fresh=await snapshot(from)
  check(fresh.active&&fresh.kind===s.kind&&fresh.nonce===Number(tx.nonce)&&fresh.balance>=maxFee+tx.value&&
   (!deadline||fresh.height+1n<deadline)&&!read(pending),'Quote or account changed. Review again.')
  const row={action,address,from,hash:signed.hash,bodyHash:signed.bodyHash}
  if(launching)row.token={name:req.name,ticker:req.ticker}
  localStorage.setItem(pending,JSON.stringify(row))
  check(read(pending)?.hash===row.hash,'Storage unavailable.')
  await dashboard()
  const sent=await rpc('arq_sendProtectedTransaction',[signed.raw,signed.proof])
  check(sent===row.hash,'Unexpected transaction ID.')
  for(let i=0;i<15;i++){
   await new Promise(resolve=>setTimeout(resolve,2200))
   if(await settle(row))return
  }
 }),true)
 if(launching||req.draft){
  control('Refresh review',dashboard)
  edit(req.draft||req)
  control('Cancel',()=>{clearRequest();return dashboard()})
 }else control('Cancel',dashboard)
}
async function issued(row,receipt){
 const {name,ticker}=row.token
 validate(name,ticker)
 check(receipt.logs.length===2,'Check the issuance receipt.')
 const [mint,event]=receipt.logs
 const m=market.abi.parseLog(mint),l=factory.abi.parseLog(event)
 const address=getAddress(mint.address)
 check(getAddress(event.address)===factoryAddress&&l.name==='Launched'&&l.args[0]===row.from&&l.args[1]===address&&l.args[2]===name&&l.args[3]===ticker,'Check launch details.')
 check(m.name==='Transfer'&&m.args[0]===ZeroAddress&&m.args[1]===address&&m.args[2]===supply,'Check initial supply.')
 const registered=await rpc('eth_call',[{to:factoryAddress,data:factory.abi.encodeFunctionData('marketOf',[symbolHash(ticker)])},'latest'])
 check(factory.abi.decodeFunctionResult('marketOf',registered)[0]===address&&keccak256(await rpc('eth_getCode',[address,'latest']))===market.hash,'Check market identity.')
 return address
}
async function settle(row){
 check(row.hash===read(pending)?.hash&&row.from===read(storage).account,'Pending record changed.')
 const r=await rpc('eth_getTransactionReceipt',[row.hash])
 if(!r){status.textContent='Waiting for the receipt. No automatic retry.';return false}
 check(r.transactionHash===row.hash&&['0x0','0x1'].includes(r.status),'Invalid receipt.')
 const height=Number(BigInt(r.blockNumber))
 const cert=certify(await fetchCertificate('/v1/blocks/'+height+'/finality/certificate.bin'),{chain,height,root:r.blockHash.slice(2)})
 check(hexlify(sha3_256(cert.body))===row.bodyHash&&new Set(cert.seats).size>=8,'The certified transaction differs.')
 const ok=r.status==='0x1'
 if(ok&&row.action==='seedLuma')await verifySeed(rpc,r)
 else if(ok&&row.address)check(getAddress(r.contractAddress)===row.address&&keccak256(await rpc('eth_getCode',[row.address,'latest']))===factory.hash,'Unexpected deployed contract.')
 if(ok&&row.action==='enroll')check((await snapshot(row.from)).kind==='protected','Enrollment unverified.')
 const launch=row.action==='launch'&&row.token
 const token=ok&&launch?await issued(row,r):null
 localStorage.setItem(last,JSON.stringify({height,hash:row.hash,address:token||(ok?row.address:null),votes:cert.seats.length,status:ok?'Success':'Reverted'}))
 localStorage.removeItem(pending)
 if(launch){
  clearRequest()
  start()
  title.textContent=ok?row.token.ticker+' is live':'Launch reverted'
  note('Block '+height+' · '+cert.seats.length+' validator signatures')
  if(ok){
   note('Token contract')
   add('code',token)
   link('View on Launchpad','https://launch.arq.fyi/#'+token)
   link('Open pair on DEX ↗','https://dex.arq.fyi/#'+token)
  }else note('The launch failed. Gas may have been charged. Check your receipt before starting again.')
  note('Transaction')
  add('code',row.hash)
  control('Return to wallet',dashboard)
 }else{
  if(!ok&&row.action==='enroll')clearRequest()
  await dashboard()
 }
 return true
}
if(top===self&&location.protocol==='https:'&&navigator.locks)dashboard().catch(()=>status.textContent='Unable to verify account state. Refresh to check again.')
else note('Open the signer directly in a secure browser.')
