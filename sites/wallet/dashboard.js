import {isWrappedAsset} from './wrapped-asset.mjs'
// Public ARQ dashboard. Never request a secret, backup or signing approval here.
import {primarySigner,previousSigner} from './signer-origins.js'
import {sculpture} from './sculpture.js'
import {verifyPayment} from './arq-checkpoint.mjs'
import qr from 'qrcode-generator'
const $=id=>document.getElementById(id)
const text=(id,s)=>$(id).textContent=s
const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
const valid=a=>typeof a==='string'&&/^[0-9a-f]{64}$/.test(a)&&!/^0+$/.test(a)
const explorer='https://explorer.arq.fyi/#'
const money=n=>{const s=BigInt(n).toString().padStart(10,'0');return (s.slice(0,-9)+'.'+s.slice(-9)).replace(/\.?0+$/,'')}
const modal=$('modal'),fields=$('fields')
const short=a=>a.slice(0,10)+'…'+a.slice(-10)
let address='',counter=0,serial=0,detected=false
function el(tag,t,parent=fields){const e=document.createElement(tag);e.textContent=t;parent.append(e);return e}
function button(t,fn,parent=fields){const e=el('button',t,parent);e.type='button';e.onclick=fn;return e}
function field(t,id){const e=el('input','',el('label',t));e.id=id;e.autocomplete='off';e.required=true;e.spellcheck=false;e.maxLength=64;return e}
function link(t,url,parent=fields){const a=el('a',t,parent);a.href=url;a.rel='noopener noreferrer';a.target='_blank';return a}
function dialog(title,action,fn){
 const n=++serial
 fields.replaceChildren();text('title',title);text('error','')
 text('submit',action||'');$('submit').hidden=!action;$('submit').disabled=false
 if(!modal.open)modal.showModal()
 $('form').onsubmit=async e=>{
  e.preventDefault();if(!fn)return
  $('submit').disabled=true;text('error','')
  try{await fn(n)}catch(err){if(n===serial)text('error',err.message)}
  finally{if(n===serial)$('submit').disabled=false}
 }
}
function close(){if(!web){loginAttempt++;profile='';window.ghostIdentity?.forget()}cancelWindow();request=null;serial++;modal.close();fields.replaceChildren()}
$('close').onclick=close
modal.oncancel=e=>{e.preventDefault();close()}
function need(condition,message){if(!condition)throw Error(message)}
let frame,model,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,prev=0,t=1
function draw(now){
 if(address||document.hidden)return
 if(!paused)frame=requestAnimationFrame(draw)
 if(now&&now-prev<40)return
 if(now){t+=Math.min(.08,(now-prev)/1000);prev=now}
 model?.render(t,paused)
}
function update(){
 cancelAnimationFrame(frame)
 text('motion',paused?'▷':'Ⅱ');$('motion').setAttribute('aria-label',paused?'Play animation':'Pause animation')
 document.body.classList.toggle('still',paused);draw(0)
}
$('motion').onclick=()=>{paused=!paused;update()}
document.addEventListener('visibilitychange',update)
function openAddress(a,passkeyWallet=false){
 web=passkeyWallet
 if(web)lastAction=Date.now()
 need(valid(a),'Check the 64-character ARQ address.')
 address=a;close()
 try{if(web)sessionStorage.removeItem('arq.public');else sessionStorage.setItem('arq.public',a)}catch{}
 cancelAnimationFrame(frame);$('welcome').hidden=$('motion').hidden=true;$('dashboard').hidden=false
 text('address',short(a)+'  ⧉');text('account',web?'Sign out':'Switch');text('kind',web?'Passkey wallet':'Public account')
 text('prepare',web?'Send ↗':'Prepare ↗')
 text('native','—');text('wrapped','—')
 $('historyLink').href=explorer+'address/'+a;text('history','')
 el('p','Inspect this address and its current state in the ARQ explorer.',$('history'))
 link('View full account ↗',explorer+'address/'+a,$('history'))
 if(web){
  if(sessionSigner===previousSigner)el('p','Previous signer · Use Wallet activity & recovery to save a recovery kit before moving to signer.arq.fyi.',$('history'))
  button('Wallet activity & recovery ↗',()=>signerWindow('manage',{from:a}),$('history'))
  button('Lock wallet',endLocal,$('history'))
 }
 refresh()
}
async function refresh(){
 const a=address,id=++counter
 try{
  const r=await fetch('/v1/'+(a?'accounts/'+a:'status'),{cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(13000)})
  const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
  let raw='',size=0
  for(;;){const {done,value}=await reader.read();if(done)break
   if((size+=value.length)>128000){await reader.cancel();throw Error('Invalid response')}
   raw+=decoder.decode(value,{stream:true})
  }
  const v=JSON.parse(raw+decoder.decode())
  if(id!==counter)return
  need(r.ok&&v.chain===chain&&Number.isSafeInteger(v.height)&&v.height>=4,'Invalid chain')
  if(a){
   need(typeof v.registered==='boolean'&&v.address===a&&isWrappedAsset(v.instant_escrow)&&[v.balance,v.instant_balance,v.nonce].every(n=>typeof n==='string'&&/^\d{1,39}$/.test(n)),'Account mismatch')
   text('native',money(v.balance));text('wrapped',money(v.instant_balance))
   text('accountState',v.registered?'Registered · nonce '+v.nonce:'Key registration required before a first payment.')
  }
  text('height','#'+v.height.toLocaleString('en-US')+' ↗');$('height').href=explorer+'block/'+v.height
  document.body.classList.add('live')
 }catch{
  if(id!==counter)return
  document.body.classList.remove('live');text('height','Feed unavailable')
  if(a){text('native','—');text('wrapped','—');text('accountState','Refresh to retry.')}
 }
}
function watch(){
 if(web){logout();return}
 dialog('View an account','View balances',()=>openAddress(input.value.trim().toLowerCase()))
 el('p','Public ARQ address only. Never enter a password, signing key or recovery words on this page.')
 const input=field('Public ARQ address','publicAddress')
 if(address){
  button('Open a passkey wallet',()=>{close();passkey()})
  button('Disconnect',endLocal)
 }
}
const origin=location.origin
let request
function launch(intent){
 if(!detected){
  dialog('Open GH0ST Wallet')
  el('p','Connect GH0ST Wallet for Chrome or use a passkey. You can view a public address here without an extension.')
  link('Download for Chrome or Android','/download/')
  button('View an address',watch);return
 }
 const id=crypto.randomUUID()
 request={id,intent,serial:serial+1}
 window.postMessage({channel:'GH0ST:open',id,intent},origin)
 dialog('Check GH0ST Wallet')
 el('p','Review the request in the extension. Compare the recipient and amount with the original payment instructions. Never type a password here.')
}
addEventListener('message',e=>{
 if(e.origin!==origin||e.source!==window)return
 const d=e.data
 if(d?.channel==='GH0ST:installed'){detected=true;return}
 if(!request||request.serial!==serial||d?.channel!=='GH0ST:public'||d.id!==request.id||!modal.open)return
 const kind=request.intent.kind;request=null
 if(kind==='connect'&&valid(d.address))openAddress(d.address)
 else if(d.error)text('error','Request closed. Open your extension and try again.')
})
window.postMessage({channel:'GH0ST:discover'},origin)
function prepare(){
 function draft(){
  const to=dest.value.trim().toLowerCase(),s=value.value.trim()
  need(valid(to)&&to!==address,'Use another valid 64-character address.')
  need(/^\d{1,30}(\.\d{1,9})?$/.test(s)&&/[1-9]/.test(s),'Use a positive amount with up to nine decimals.')
  return {kind:'draft',from:address,to,asset:asset.value,amount:s}
 }
 dialog(web?'Send on ARQ':'Prepare a payment',web?'Review with passkey ↗':'Open in Chrome wallet ↗',()=>{
  const q=draft()
  if(!web)return launch(q)
  const [whole,frac='']=q.amount.split('.'),units=BigInt(whole+frac.padEnd(9,'0'))
  need(units<2n**128n,'Amount out of range.')
  signerWindow('pay',{from:q.from,to:q.to,asset:q.asset,units:String(units)})
 })
 el('p',web?'Check the recipient and maximum fee again in the signer.':'Review the full address, amount and fee on your signing device. A QR code only carries a draft.')
 const asset=el('select','',el('label','Asset'));asset.id='asset'
 for(const ticker of ['wGH0ST','ARQ'])el('option',ticker,asset)
 const dest=field('Public ARQ recipient','recipient'),value=field('Amount','amount');value.inputMode='decimal'
 if(!web)button('Review on Android →',()=>{
  try{
   const q=draft(),[whole,frac='']=q.amount.split('.'),units=BigInt(whole+frac.padEnd(9,'0'))
   need(units<2n**128n,'Amount is too large.')
   const expires=Date.now()+300000
   dialog('Scan with GH0ST Wallet')
   const epoch=serial
   el('p','On Android, open ARQ wallet → Send → Scan web payment QR. Compare the recipient with your original payment instructions.')
   renderQr(['ARQ1',chain,q.from,q.to,q.asset,units,expires].join('|'))
   el('h3',q.amount+' '+q.asset)
   el('code',q.to)
   el('p','Public draft · Expires in 5 minutes. The phone submits the payment after review. Check Activity on the phone before retrying.')
   setTimeout(()=>{if(modal.open&&epoch===serial){dialog('Draft expired');button('Prepare again',prepare)}},300000)
  }catch(e){text('error',e.message)}
 })
}
function renderQr(data){
  const code=qr(0,'M');code.addData(data);code.make()
  const c=el('canvas','');c.className='qr';const n=code.getModuleCount()
  // Keep modules on an integer CSS grid, including at narrow mobile widths.
  const scale=Math.max(2,Math.floor(Math.min(fields.clientWidth-2,384)/(n+8)))
  c.width=c.height=(n+8)*scale;const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.width);ctx.fillStyle='black'
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(code.isDark(i,j))ctx.fillRect((j+4)*scale,(i+4)*scale,scale,scale)
}
function receive(){
 dialog('Receive on ARQ')
 renderQr(address)
 el('p',web?'Check the full address against your backup before funding it.': 'Compare this address with Receive in your own wallet. Back up your wallet before funding it.')
 el('code',address)
 const b=button('Copy public address',async()=>{try{await navigator.clipboard.writeText(address);b.textContent='Copied'}catch{text('error','Select the address above to copy it.')}})
}
// Identity selects a local profile. The signer returns only public data.
let sessionSigner=primarySigner
let pending,profile='',web=false,loginAttempt=0,lastAction=0
function cancelWindow(){
 if(!pending)return
 const current=pending;pending=null
 clearInterval(current.poll)
 try{current.win.close()}catch{}
}
function resetSession(){
 loginAttempt++;cancelWindow();sessionSigner=primarySigner
 if(web)try{sessionStorage.removeItem('arq.public')}catch{}
 profile='';web=false
}
function logout(){
 resetSession()
 const out=window.ghostIdentity?.logout()
 Promise.race([out,new Promise(r=>setTimeout(r,1200))]).catch(()=>{}).finally(()=>location.reload())
}
function endLocal(){
 resetSession();window.ghostIdentity?.forget()
 try{sessionStorage.removeItem('arq.public')}catch{}
 location.reload()
}
function signerWindow(kind,detail={},target=kind==='open'?primarySigner:sessionSigner){
 need(target===primarySigner||target===previousSigner,'Unknown signer.')
 need(location.origin==='https://wallet.arq.fyi','Use wallet.arq.fyi for the passkey signer.')
 if(profile&&!window.ghostIdentity?.active()){endLocal();return}
 cancelWindow()
 const nonce=crypto.randomUUID()
 const win=window.open(target+'/','_blank','popup,width=515,height=785')
 if(!win){dialog('Allow pop-ups');el('p','Allow pop-ups from wallet.arq.fyi and try again.');return}
 lastAction=Date.now()
 const current=pending={target,win,job:{kind,profile,id:nonce,...detail},sent:false}
 dialog('Check the signer')
 el('p','Continue only in the new window at')
 el('code',new URL(target).hostname)
 el('p','Use a device passkey. Only the signer can open an encrypted web backup. If the address differs, close the window.')
 button('Return to signer',()=>win.focus())
 current.poll=setInterval(()=>{
  if(current!==pending)return
  if(win.closed||Date.now()-lastAction>=600000){
   cancelWindow();text('error','Signer closed. Check activity before retrying a payment.')
  }
 },1000)
}
addEventListener('message',e=>{
 const q=pending,d=e.data
 if(!q||!modal.open||e.origin!==q.target||e.source!==q.win)return
 if(d?.channel==='ARQ:ready'&&!q.sent){
  q.sent=true;q.win.postMessage({channel:'ARQ:request',job:q.job},q.target);return
 }
 if(d?.channel!=='ARQ:result'||!q.sent||d.id!==q.job.id)return
 clearInterval(q.poll);pending=null
 if(!valid(d.address)||(q.job.from&&d.address!==q.job.from)){close();return}
 sessionSigner=q.target
 openAddress(d.address,true)
 if(valid(d.tx)){
  el('p','Last submission · check the receipt before retrying.',$('history'))
  link('Check '+short(d.tx)+' ↗',explorer+'tx/'+d.tx,$('history'))
 }
})
async function social(provider){
 const attempt=++loginAttempt
 profile=''
 dialog('Sign in with '+(provider==='google'?'Google':'Apple'))
 el('p','Continue through Internet Identity. Your social account selects a profile. Every payment still requires your wallet passkey.')
 const n=serial
 try{
  need(window.ghostIdentity,'Sign-in unavailable. Reload or use your wallet passkey.')
  const hash=await window.ghostIdentity.login(provider)
  if(attempt!==loginAttempt||n!==serial||!modal.open)return
  need(valid(hash),'Please sign in again.')
  profile=hash;lastAction=Date.now()
  dialog('You’re signed in')
  el('p','Open your wallet or set up a new passkey on this device. If you have used this wallet elsewhere, choose Restore in the signer.')
  button('Continue to wallet ↗',()=>signerWindow('open')).className='gold'
  button('Sign out',logout)
 }catch(err){if(n===serial&&modal.open)text('error',err.message)}
}
function passkey(){
 loginAttempt++;profile='';window.ghostIdentity?.forget()
 try{signerWindow('open')}catch(err){text('notice',err.message)}
}
$('passkey').onclick=passkey
for(const provider of ['google','apple'])$(provider).onclick=()=>social(provider)
for(const event of ['pointerdown','keydown'])addEventListener(event,e=>{if(e.isTrusted)lastAction=Date.now()})
addEventListener('pagehide',()=>{cancelWindow();window.ghostIdentity?.forget()})
addEventListener('pageshow',e=>{if(e.persisted&&(profile||web))endLocal()})
setInterval(()=>{
 if((web||profile)&&(Date.now()-lastAction>900000||(profile&&!window.ghostIdentity?.active())))endLocal()
},5000)

$('connect').onclick=()=>launch({kind:'connect'})
$('viewAddress').onclick=watch
$('backupHelp').onclick=()=>{
 dialog('Web wallet recovery')
 el('p','Save the encrypted JSON file and keep the separate 64-character code offline. Open Continue with passkey → Restore encrypted backup on a new device. Use the code only in the official signer or installed wallet.')
 el('code',new URL(primarySigner).hostname)
 el('h3','Already have a Netlify passkey?')
 el('p','Open your previous wallet on the original browser. Under Wallet activity & recovery, make a recovery kit. Lock the wallet, then restore the kit at signer.arq.fyi and check that the address matches.')
 el('code',new URL(previousSigner).hostname)
 button('Open previous wallet ↗',()=>{loginAttempt++;profile='';window.ghostIdentity?.forget();signerWindow('open',{},previousSigner)})
 el('p','Google and Apple sign-in alone cannot restore your wallet. Losing your browser storage and recovery kit can permanently block access. Try a restore before funding.')
 el('h3','Android and Chrome')
 el('p','Create or restore an ARQ wallet inside GH0ST Wallet for Android or Chrome. Choose Save encrypted file, then reopen that file in the app to check it.')
 el('p','Keep two copies in separate places. Save your password separately. Your Robinhood recovery words cannot restore an ARQ account.')
 el('p','Never share a recovery code, wallet password or file with support.')
 button('Connect Chrome wallet',()=>launch({kind:'connect'}))
}
$('account').onclick=watch
$('prepare').onclick=prepare
$('receive').onclick=$('address').onclick=receive
$('bridge').onclick=()=>{dialog('Bridge GH0ST');el('p','Connect a standard EVM wallet such as Rabby. Your GH0ST travels between Robinhood and ARQ EVM at the same address. Your native ARQ account is separate.');link('Open GH0ST Bridge ↗','https://bridge.arq.fyi/')}
$('refresh').onclick=refresh
$('proof').onclick=()=>{
 dialog('Verify a payment','Check signatures',async id=>{
  const tx=fieldTx.value.trim().toLowerCase()
  need(valid(tx),'Check the transaction ID.')
  const result=await verifyPayment(tx)
  if(id!==serial)return
  dialog('Signatures verified')
  el('p',(result.kind||'Payment')+' · Block '+result.height+' · Category 5 · '+result.seats.length+' of '+(result.total||4)+' · '+result.seats.map(i=>'V'+i).join(', '))
  el('h3',money(result.amount)+' '+(result.asset||'ARQ'))
  el('p','From');el('code',result.sender);el('p','To');el('code',result.recipient)
  link('Open receipt ↗',explorer+'tx/'+tx)
 })
 el('p','Check an ARQ payment, batch transfer, bridge credit or burn. Current blocks need eight of twelve Category 5 signatures. A burn confirms the ARQ step only.')
 const fieldTx=field('ARQ transaction ID','tx')
}
let saved
try{saved=sessionStorage.getItem('arq.public')}catch{}
if(valid(saved))openAddress(saved)
else{
 update();refresh()
 sculpture($('space'),$('drag')).then(m=>{
  model=m
  new ResizeObserver(()=>{if(!address){m.resize();update()}}).observe($('space'))
  update()
 }).catch(()=>$('space').classList.add('fallback'))
}
setInterval(()=>{if(!document.hidden)refresh()},20000)
