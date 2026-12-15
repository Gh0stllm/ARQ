import {checkSnapshot} from '../../../../evm/wallet/certificates.mjs'
import {parseDraft} from './phone.js'
import {activityId,historyFor,reserve,unused,exclusive,limitedJSON} from './guard.js'
import qr from 'qrcode-generator'
import {createReceivingKey,receivingAddress,signEnvelope} from '../vendor/arq-native.mjs'
import {verifyPayment} from '../vendor/arq-checkpoint.mjs'
import {chain,escrow,valid,check,encrypt,unlock,parse,vaultId,selectedId} from './vault.js'
import {sculpture} from './sculpture.js'
const $=id=>document.getElementById(id)
const modal=$('modal'),fields=$('fields'),form=$('form')
const network=PLATFORM==='Chrome'?'https://vmi3773799.contaboserver.net':''
const explorer='https://explorer.arq.fyi/#'
const text=(id,t)=>$(id).textContent=t
const shorten=a=>a.slice(0,10)+'…'+a.slice(-10)
const money=n=>{const s=BigInt(n).toString().padStart(10,'0');return (s.slice(0,-9)+'.'+s.slice(-9)).replace(/\.?0+$/,'')}
const amount=s=>{
 check(/^\d{1,30}(\.\d{1,9})?$/.test(s),'Enter a positive decimal with up to nine decimal places.')
 const [whole,part='']=s.split('.'),n=BigInt(whole+part.padEnd(9,'0'))
 check(n>0n&&n<2n**128n,'Amount out of range.');return n
}
function node(tag,content,parent=fields){
 const e=document.createElement(tag);e.textContent=content;parent.append(e);return e
}
const note=t=>node('p',t)
function anchor(parent,title,url){
 const a=node('a',title,parent);a.href=url;a.rel='noopener noreferrer';a.target='_blank';return a
}
function button(title,fn,parent=fields){
 const b=node('button',title,parent);b.type='button';b.onclick=fn;return b
}
function input(label,id,type='text'){
 const e=node('input','',node('label',label))
 e.type=type;e.id=id;e.spellcheck=false;e.required=true;e.autocomplete=type==='password'?'current-password':'off'
 e.maxLength=type==='password'?256:100
 return e
}
function error(e){return e instanceof SyntaxError?'Invalid file or response.':e.message||'Operation failed.'}
let busy=false,epoch=0,account='',refreshId=0
function popup(title,action,fn){
 fields.replaceChildren()
 text('title',title);text('error','')
 const n=++epoch
 $('submit').hidden=!action;text('submit',action||'')
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 form.onsubmit=async e=>{
  e.preventDefault()
  if(busy||!fn)return
  busy=true;form.setAttribute('aria-busy','true');$('submit').disabled=$('close').disabled=true;text('error','')
  try{await fn()}catch(err){if(n===epoch)text('error',error(err))}
  finally{busy=false;form.removeAttribute('aria-busy');$('submit').disabled=$('close').disabled=false}
 }
}
function dismiss(){epoch++;modal.close();fields.replaceChildren();form.onsubmit=null}
$('close').onclick=dismiss;modal.oncancel=e=>{e.preventDefault();if(!busy)dismiss()}
window.addEventListener('pagehide',()=>{if(!busy)dismiss()})
document.addEventListener('visibilitychange',()=>{if(document.hidden)fields.querySelectorAll('input[type=password]').forEach(e=>e.value='')})
const checkedId=a=>'ghost.checked.'+a
function unverified(a){const v=vault(a);return !v.watch&&localStorage.getItem(checkedId(a))!==v.iv}
function save(v,restored=false){
 const key=vaultId(v.address),prior=localStorage.getItem(key)
 check(!prior||JSON.parse(prior).watch||JSON.parse(prior).sealed===v.sealed,'This address already has an encrypted wallet here. Switch to that account.')
 localStorage.setItem(key,JSON.stringify(v))
 if(restored)localStorage.setItem(checkedId(v.address),v.iv)
 choose(v.address)
}
function vault(a){
 const raw=localStorage.getItem(vaultId(a))
 check(raw,'Missing wallet. Restore from your backup.')
 const v=JSON.parse(raw)
 check(v.address===a&&valid(a),'Account mismatch.')
 return v.watch?{address:a,watch:true}:parse(raw)
}
function choose(a){
 const v=vault(a)
 $('send').disabled=true
 localStorage.setItem(selectedId,a);account=a;dismiss()
 $('dashboard').hidden=false;$('welcome').hidden=true;stopArt()
 const pending=unverified(a)
 text('notice',pending?'Back up this wallet before funding it. Reopen the saved file to check that it works.':'')
 text('address',pending?'Check backup →':shorten(a)+'  ⧉')
 text('backup',pending?'Save and verify backup →':'Export encrypted backup ↓')
 $('receive').hidden=$('bridge').hidden=$('historyLink').hidden=pending
 text('account',pending?'Accounts':shorten(a));text('kind',v.watch?'Watch only':'Encrypted wallet')
 $('historyLink').href=explorer+'address/'+a
 $('backup').hidden=!!v.watch;$('send').hidden=!!v.watch||pending
 text('native','—');text('wrapped','—')
 activity();refresh()
}
function list(){
 popup('Accounts')
 for(const k of Object.keys(localStorage).filter(k=>k.startsWith(vaultId('')))){
  const a=k.slice(vaultId('').length)
  if(valid(a))button((a===account?'✓ ':'')+(unverified(a)?'Backup needed · '+a.slice(-6):shorten(a))+(vault(a).watch?' · Watch':''),()=>choose(a))
 }
 button('Create wallet',create);button('Restore backup',restore);button('Watch address',watch)
 if(account)button('Hide dashboard',()=>{localStorage.removeItem(selectedId);location.reload()})
}
function migrate(){
 popup('Import a signing file','Encrypt on this device',async()=>{
  const f=file.files[0],p=pass.value,c=again.value
  pass.value=again.value=''
  check(p===c&&f?.size===4033,'Check the file and matching passwords.')
  const key=new Uint8Array(await f.arrayBuffer())
  try{
   const v=await encrypt(key,p)
   const test=await unlock(v,p);test.fill(0)
   save(v);backup()
  }finally{key.fill(0)}
 })
 note('For existing .arqkey accounts only. Choose a new password of at least 14 characters. Keep the original file offline until you have tested recovery.')
 const file=input('ARQ signing file','file','file');file.accept='.arqkey'
 const pass=input('New password','pass','password'),again=input('Repeat password','again','password')
 pass.autocomplete=again.autocomplete='new-password'
}
function create(){
 popup('Create a wallet','Create encrypted wallet',async()=>{
  const p=pass.value,c=confirm.value;pass.value=confirm.value=''
  check(p===c,'Passwords do not match.')
  const sk=createReceivingKey()
  try{
   const v=await encrypt(sk,p)
   const test=await unlock(v,p);test.fill(0)
   save(v);backup()
  }finally{sk.fill(0)}
 })
 note('Use a unique password of at least 14 characters. You need it with your backup to restore this ARQ wallet.')
 const pass=input('Password','pass','password'),confirm=input('Confirm password','again','password')
 pass.autocomplete=confirm.autocomplete='new-password'
}
function backup(){
 const v=vault(account),data=JSON.stringify(v)
 check(!v.watch,'Watch-only account.')
 popup(unverified(account)?'Back up before receiving':'Save your backup')
 note('Keep this encrypted file and your password separately. Anyone with both can spend your funds. Test the backup on another device before funding.')
 modal.oncancel=e=>{e.preventDefault();if(!busy)$('close').click()}
   if(!unverified(account))node('code',account)
 button('Save encrypted file ↓',()=>{
  if(PLATFORM==='Android'){
   window.GhostPort.postMessage(JSON.stringify({backup:data}));return
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
  a.download='GH0ST-'+account.slice(0,12)+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 })
 button('Check a saved backup',()=>restore(account))
}
function restore(expected=''){
 popup(expected?'Check backup':'Restore wallet',expected?'Check file':'Restore account',async()=>{
  const f=file.files[0],p=pass.value;pass.value=''
  check(f&&f.size<=9000,'Choose the encrypted GH0ST JSON file.')
  const v=parse(await f.text())
  check(!expected||v.address===expected,'This file belongs to another account.')
  const sk=await unlock(v,p);sk.fill(0)
  if(expected){
   check(vault(expected).sealed===v.sealed,'Select the current backup for this account.')
   localStorage.setItem(checkedId(expected),v.iv);choose(expected)
   popup('Backup verified');note('This file and password restored the matching address. Keep them in separate places.');node('code',v.address)
  }else save(v,true)
 })
 note('Select an encrypted GH0ST ARQ backup. Never enter a recovery phrase or upload a raw signing key.')
 const file=input('Backup file','file','file');file.accept='.json,application/json'
 const pass=input('Backup password','pass','password')
}
function watch(){
 popup('Watch account','View balances',()=>{
  const a=addr.value.trim().toLowerCase();check(valid(a),'Use the full 64-character ARQ address.')
  if(localStorage.getItem(vaultId(a)))choose(a);else save({address:a,watch:true})
 })
 note('Public address only. A watched account cannot sign payments.')
 const addr=input('ARQ address','watchAddress')
}
function receive(bridge=false){
 const a=account
 if(unverified(a))return backup()
 popup(bridge?'Bridge GH0ST':'Receive on ARQ')
 if(bridge){
  note('Open the bridge in an EVM wallet browser such as Rabby. Use the same account on Robinhood and ARQ EVM for deposits and returns.')
  note('Your native ARQ address is separate. Never send tokens directly to an escrow or share a recovery file.')
  anchor(fields,'Open GH0ST Bridge ↗','https://bridge.arq.fyi/')
  return
 }
  const code=qr(0,'M');code.addData(a);code.make()
  const c=node('canvas','');c.className='qr';const n=code.getModuleCount()
  c.width=c.height=(n+8)*7;const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.width);ctx.fillStyle='black'
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(code.isDark(i,j))ctx.fillRect((j+4)*7,(i+4)*7,7,7)
 note('Use only for ARQ and wGH0ST on ARQ mainnet.')
 node('code',a)
 const b=button('Copy address',async()=>{try{await navigator.clipboard.writeText(a);b.textContent='Copied'}catch{text('error','Select and copy the full address above.')}})

}
async function rpc(path,body){
 let data
 if(body&&PLATFORM==='Android'){
  data=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Timeout')),95000)
   GhostPort.onmessage=e=>{clearTimeout(timer);try{resolve(JSON.parse(e.data))}catch{reject(Error('Invalid response'))}}
   GhostPort.postMessage(JSON.stringify({signed:btoa(String.fromCharCode(...body))}))
  })
 }else{
  const r=await fetch(network+'/v1/'+path,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(body?95000:14000),...(body?{method:'POST',body,headers:{'Content-Type':'application/octet-stream'}}:{})})
  check(r.ok,'ARQ request failed. Try refreshing.');data=await limitedJSON(r)
 }
 if(body&&typeof data.height==='string'&&/^\d+$/.test(data.height))data.height=Number(data.height)
 check(data.chain===chain&&Number.isSafeInteger(data.height)&&data.height>=4,'Invalid ARQ network response.')
 return data
}
async function snapshot(a){
 const ac=await rpc('accounts/'+a)
 check(ac.address===a&&ac.instant_escrow===escrow&&typeof ac.registered==='boolean'&&
 [ac.balance,ac.instant_balance,ac.version,ac.nonce].every(n=>typeof n==='string'&&/^\d{1,39}$/.test(n)),'Unexpected account or escrow.')
 return ac
}
async function refresh(){
 const a=account,id=++refreshId
 try{
  const pending=a&&unverified(a)
  const ac=a&&!pending?await snapshot(a):await rpc('status')
  if(refreshId!==id)return
  text('height','#'+ac.height.toLocaleString('en-US')+' ↗');$('height').href=explorer+'block/'+ac.height
  document.body.classList.add('live')
  if(pending){text('accountState','Backup required');return}
  if(a){
   text('wrapped',money(ac.instant_balance));text('native',money(ac.balance))
   $('send').disabled=ac.version!=='0';text('accountState',ac.version!=='0'?'Custom policy · view only':ac.registered?'Registered · nonce '+ac.nonce:'First payment requires key registration.')
  }
 }catch(e){
  if(refreshId!==id)return
  document.body.classList.remove('live');text('height','Offline · Explorer ↗')
  if(a){$('send').disabled=true;text('accountState','Balances unavailable. Refresh to try again.');text('wrapped','—');text('native','—')}
 }
}

function activity(){
 const rows=historyFor(account)
 text('history','')
 if(!rows.length)node('p','Payments submitted from this device appear here.',$('history'))
 for(const job of rows.slice(0,5)){
  const row=node('div','',$('history'));row.className='entry'
  const b=button(job.label+' · '+job.status,()=>inspect(job),row)
  b.title=job.tx
 }
}
function record(a,job){
 reserve(a,job)
 if(a===account)activity()
}
function inspect(job){
 popup(job.label)
 node('code',job.tx);note(job.status==='Submitted'?'Submitted. Check the signed receipt for confirmation.':'Check the transaction before sending again. A lost response can still mean a successful transfer.')
 anchor(fields,'View transaction ↗',explorer+'tx/'+job.tx)
 if(!job.register)button('Verify payment',()=>proof(job.tx))
 button('Check status',async()=>{
  const id=epoch
  try{
   const tx=await rpc('transactions/'+job.tx)
   check(tx.tx===job.tx&&tx.sender===account&&tx.success===true,'Receipt mismatch.')
   if(id!==epoch)return
   record(account,{...job,status:'Included'});note('Reported in block '+tx.height);refresh()
  }catch{if(id===epoch)text('error','No matching successful receipt yet.')}
 })
}
function validateSpend(a,ac,wrapped,n,register){
 check(ac.version==='0'&&ac.registered===!register,'Account policy changed. Refresh first.')
 const bal=BigInt(wrapped?ac.instant_balance:ac.balance)
 check(bal>=n+70000n,'Leave 0.00007 '+(wrapped?'wGH0ST':'ARQ')+' available for the maximum fee.')
 unused(a,ac.nonce,ac.height)
}
function send(draft){
 const a=account,v=vault(a)
 check(!v.watch&&!unverified(a),'Verify your backup before sending.')
 popup('Send on ARQ','Review',async()=>{
  const wrapped=asset.value==='wGH0ST',to=address.value.trim().toLowerCase(),n=amount(value.value.trim())
  check(valid(to)&&to!==a,'Use another nonzero 64-character ARQ address.')
  const ac=await snapshot(a)
  const voters=await checkSnapshot(ac,network)
  check(address.value.trim().toLowerCase()===to&&n===amount(value.value.trim())&&wrapped===(asset.value==='wGH0ST'),'Details changed. Review again.')
  const register=!ac.registered,units=register?0n:n,token=wrapped?'wGH0ST':'ARQ'
  validateSpend(a,ac,wrapped,units,register)
  const expiry=ac.height+60
  popup(register?'Register signing key':'Review payment',register?'Sign registration':'Sign and send',async()=>{
   const p=pass.value;pass.value=''
   await exclusive(a,async()=>{
   const keyFile=await unlock(v,p)
   let signed
   try{
    const fresh=await snapshot(a)
    await checkSnapshot(fresh,network)
    check(!document.hidden&&(!draft?.deadline||Date.now()<draft.deadline),'Review expired. Start again.')
    check(!unverified(a)&&vault(a).sealed===v.sealed&&localStorage.getItem(selectedId)===a&&fresh.nonce===ac.nonce&&fresh.height>=ac.height&&fresh.height<expiry,'Account or nonce changed, or review expired. Start again.')
    validateSpend(a,fresh,wrapped,units,register)
    signed=signEnvelope({keyFile,chain,sender:a,nonce:ac.nonce,expiry:String(expiry),recipient:to,amount:units,register:register&&!wrapped,
     wrapped:wrapped?{action:register?'register':'transfer',escrow:'0x'+escrow}:undefined})
   }finally{keyFile.fill(0)}
   const job={tx:signed.id,label:register?'Registration':money(n)+' '+token,nonce:ac.nonce,register,expiry,status:'Pending'}
   record(a,job)
   try{
    const r=await rpc('transactions',signed.wire)
    check(r.tx===signed.id&&[true,'true'].includes(r.success),'Unexpected response.')
    record(a,{...job,status:'Submitted'});inspect({...job,status:'Submitted'})
    if(register){
     note('Once registration is confirmed, review your payment separately.')
     button('Continue payment',async()=>{
      const id=epoch
      try{
       const now=await snapshot(a)
       if(epoch!==id)return
       check(now.registered&&BigInt(now.nonce)>BigInt(ac.nonce),'Waiting for registration. Try again shortly.')
       send({token,to,n,deadline:draft?.deadline})
      }catch(e){if(epoch===id)text('error',error(e))}
     })
    }
   }catch{inspect(job)}
   refresh()
   })
  })
  if(register)note('First use requires registering your public key. This step sends no tokens to the recipient. Review the payment separately after registration.')
  else{node('h3',money(n)+' '+token);note('To');node('code',to)}
  note('From');node('code',a)
  note('Category 5 · Block '+ac.height+' · '+voters.length+' of 12 signatures verified')
  note('Maximum fee 0.00007 '+token+' · Nonce '+ac.nonce+' · Valid through block '+expiry)
  const pass=input('Confirm with wallet password','pass','password')
 })
 if(PLATFORM==='Android'&&!draft){
  const scan=button('Scan web payment QR',()=>{
   if(busy||scan.disabled)return
   const id=epoch;scan.disabled=true
   GhostPort.onmessage=e=>{
    scan.disabled=false
    if(epoch!==id||busy)return
    try{
     const {draft:raw}=JSON.parse(e.data)
     const q=parseDraft(raw,chain,a)
     send(q);note('Scanned draft. Check the full address and amount with the recipient before signing.')
    }catch(err){text('error',error(err))}
   }
   GhostPort.postMessage(JSON.stringify({scan:true}))
  })
 }
 const asset=node('select','',node('label','Asset'));asset.id='asset'
 for(const t of ['wGH0ST','ARQ'])node('option',t,asset)
 const address=input('Recipient · 64-character ARQ address','recipient')
 const value=input('Amount','amount');value.inputMode='decimal'
 if(draft){asset.value=draft.token;address.value=draft.to;value.value=money(draft.n);if(draft.deadline)asset.disabled=address.readOnly=value.readOnly=true}
 note('The fee is charged in the selected asset. Check the full recipient before signing.')
}
function proof(tx=''){
 popup('Verify a payment','Check signatures',async()=>{
  const id=field.value.trim().toLowerCase();check(valid(id),'Enter a 64-character transaction ID.')
  const result=await verifyPayment(id)
  popup('Signatures verified')
  note((result.kind||'Payment')+' · Block '+result.height+' · Category 5 · '+result.seats.length+' of '+(result.total||4)+' · '+result.seats.map(i=>'V'+i).join(', '))
  node('h3',money(result.amount)+' '+(result.asset||'ARQ'))
  note('From');node('code',result.sender);note('To');node('code',result.recipient)
  anchor(fields,'Open receipt ↗',explorer+'tx/'+id)
 })
 note('Check an ARQ payment, batch transfer, bridge credit or burn. Current blocks need eight of twelve Category 5 signatures. A burn confirms the ARQ step only.')
 const field=input('ARQ transaction ID','tx');field.value=tx
}
let stopArt=()=>{}
function art(){
 const el=$('space'),reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let stopped=reduced.matches,frame,last=0,model,t=1
 function draw(now){
  if(document.hidden||account)return
  if(!stopped)frame=requestAnimationFrame(draw)
  if(now&&now-last<40)return
  if(now){t+=Math.min(.08,(now-last)/1000);last=now}
  model?.render(t,stopped)
 }
 function sync(){
  cancelAnimationFrame(frame)
  text('motion',stopped?'▷':'Ⅱ');$('motion').setAttribute('aria-label',stopped?'Play animation':'Pause animation')
  document.body.classList.toggle('still',stopped);draw(0)
 }
 const size=new ResizeObserver(()=>{if(!account&&model){model.resize();sync()}})
 stopArt=()=>{cancelAnimationFrame(frame);size.disconnect();$('motion').hidden=true}
 $('motion').onclick=()=>{stopped=!stopped;sync()}
 reduced.onchange=()=>{stopped=reduced.matches;sync()}
 document.addEventListener('visibilitychange',sync)
 sync()
 sculpture(el,$('drag')).then(m=>{if(!account){model=m;size.observe(el);sync()}}).catch(()=>{el.classList.add('fallback')})
}
for(const [id,fn] of Object.entries({create,restore:()=>restore(),watch,account:list,backup,send,receive:()=>receive(),bridge:()=>receive(true),address:()=>receive(),refresh,proof:()=>proof()})){
 $(id).onclick=()=>{try{fn()}catch(e){text('notice',error(e))}}
}
text('platform','GH0ST · '+PLATFORM+' beta · 0.9.2')
$('legacy').hidden=PLATFORM!=='Chrome'
$('legacy').onclick=migrate
if(PLATFORM==='Chrome')indexedDB.deleteDatabase('gh0st-arq-account')
try{
 const a=localStorage.getItem(selectedId)
 if(valid(a))choose(a);else{art();refresh()}
}catch{ text('notice','Could not load this device’s wallet. Check browser storage or restore a backup.') }
setInterval(()=>{if(!document.hidden)refresh()},20000)

// Only packaged Chrome pages can read a public dashboard request. Never accept a signing command.
if(PLATFORM==='Chrome'&&location.hash.startsWith('#request=')){
 const requestId=location.hash.slice(9)
 const call=data=>chrome.runtime.sendMessage({requestId,...data})
 ;(async()=>{
  let q
  for(let i=0;i<8&&!q;i++){q=await call({readIntent:true});if(!q)await new Promise(r=>setTimeout(r,100))}
  if(!q)return
  if(!account||unverified(account)||vault(account).watch){
   await call({cancel:true})
   text('notice','Choose a backed-up account in this extension, then reconnect from wallet.arq.fyi.')
   return
  }
  if(q.kind==='connect'){
   const shared=account
   popup('Share public address?','Share address',async()=>{
    check(account===shared&&localStorage.getItem(selectedId)===shared&&!unverified(shared)&&!vault(shared).watch,'Selected account changed.')
    check(await call({share:shared}),'Request expired. Reconnect from your dashboard.')
    dismiss();window.close()
   })
   note('wallet.arq.fyi will see only this public address and its on-chain activity. No payment is authorized.')
   modal.oncancel=e=>{e.preventDefault();if(!busy)$('close').click()}
   if(!unverified(account))node('code',account)
   $('close').onclick=async()=>{dismiss();await call({cancel:true});window.close()}
  }else if(q.kind==='draft'){
   check(await call({complete:true}),'Request expired.')
   check(account===q.from,'Different account selected. Check the sender in your extension.')
   send({token:q.asset,to:q.to,n:amount(q.amount)})
   note('Draft from wallet.arq.fyi. Check the recipient and amount against your original instructions.')
  }
 })().catch(e=>text('notice',error(e)))
}
