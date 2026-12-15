import {checkSnapshot} from '../../../evm/wallet/certificates.mjs'
import {exact as host,accounts,load,access,enroll,seal,readKit,portable,save} from './vault.js'
import {isWrappedAsset} from '../wrapped-asset.mjs'
import {chain,valid,check} from '../installed/src/vault.js'
import {limitedJSON,exclusive,unused,reserve,historyFor} from '../installed/src/guard.js'
import {signEnvelope} from '../installed/vendor/arq-native.mjs'
const home='https://wallet.arq.fyi'
import {previousSigner} from '../signer-origins.js'
document.querySelector('.origin').textContent=location.hostname
const $=id=>document.getElementById(id)
const parentWindow=window.opener, page=$('fields')
let started=Date.now(),job,ended=false,busy=false
const maxAge=600000
const note=t=>node('p',t)
const short=a=>a.slice(0,10)+'…'+a.slice(-10)
const money=n=>{const s=BigInt(n).toString().padStart(10,'0');return (s.slice(0,-9)+'.'+s.slice(-9)).replace(/\.?0+$/,'')}
const owned=a=>{const v=load(a);check(!job.profile||v.profile===job.profile,'This account belongs to another login. Use the passkey option.');return v}
function node(tag,t,parent=page){const e=document.createElement(tag);e.textContent=t;parent.append(e);return e}
function view(title,step='ARQ MAINNET · BETA'){
 page.replaceChildren();$('title').textContent=title;$('step').textContent=step;$('status').textContent='';window.scrollTo(0,0)
}
function active(){
 check(!ended&&parentWindow&&!parentWindow.closed&&Date.now()-started<maxAge,'Request expired. Restart in GH0ST Wallet.')
}
function finish(result={}){
 if(ended)return
 ended=true
 if(job)parentWindow?.postMessage({channel:'ARQ:result',id:job.id,...result},home)
 view('Request closed');window.close()
}
$('cancel').onclick=()=>finish()
function action(label,fn,primary=false){
 const b=node('button',label)
 if(primary)b.className='primary'
 b.onclick=async e=>{
  if(!e.isTrusted||busy||ended)return
  busy=true;document.body.classList.add('busy');$('status').textContent=''
  try{active();await fn()}catch(err){
   if(!ended)$('status').textContent=err.name==='NotAllowedError'?'Passkey cancelled or unavailable. Try again on your passkey device.':
    err.name==='SyntaxError'?'Invalid backup or response.':err.message||'Please try again.'
  }finally{busy=false;document.body.classList.remove('busy')}
 }
 return b
}
function input(label,type){
 const f=node('input','',node('label',label));f.type=type;f.autocomplete='off';f.spellcheck=false
 if(type==='file')f.accept='.json,application/json'
 else f.maxLength=64
 return f
}
function showData(v){
 node('code',v.address)
 note('Share this public address with wallet.arq.fyi. Your passkey stays with your device.')
}
function kitInputs(button,callback){
 const file=input('Encrypted JSON backup','file')
 const code=input('64-character recovery code','password')
 action(button,async()=>{
  const raw=code.value;code.value=''
  const kit=await readKit(file.files[0],raw)
  active();await callback(kit)
 },true)
}
function backup(v,kit,initial){
 view('Keep these apart','RECOVERY · 1 OF 2')
 note('Save this private code in a password manager or write it down offline. You need it with the encrypted file if you lose your passkey.')
 const privateCode=node('code',kit.code)
 privateCode.id='recovery-code'
 const a=node('a','Download encrypted backup')
 const url=URL.createObjectURL(new Blob([JSON.stringify(kit.recovery)],{type:'application/json'}))
 a.href=url;a.download='GH0ST-web-'+v.address.slice(0,12)+'.json'
 const next=action('I saved both · Check backup',()=>{
  URL.revokeObjectURL(url)
  view('Check your backup','RECOVERY · 2 OF 2')
  note('Open the file you saved and re-enter the separate code. Both are checked here on this device.')
  kitInputs('Verify and open wallet',async proof=>{
   check(proof.address===v.address&&proof.recovery.sealed===kit.recovery.sealed,'Use the backup you just saved.')
   if(initial)await save(v)
   active();finish({address:v.address,verified:true})
  })
  action('Show my code again',()=>backup(v,kit,initial))
 },true)
 next.disabled=true;a.onclick=()=>{next.disabled=false}
 note('The code and file together can transfer all funds. Never send them to anyone. Closing before verification cancels a new wallet.')
}
async function newKey(kit,replacing){
 const id=await enroll()
 active()
 view('Confirm your passkey','DEVICE PROTECTION')
 note('Use the new passkey once more to check that this device supports encrypted wallet storage.')
 action('Verify passkey',async()=>{
  const {v,kit:recovery}=await seal(id,job.profile,kit)
  active()
  if(kit){await save(v,replacing);finish({address:v.address,verified:true})}
  else backup(v,recovery,true)
 },true)
}
function restore(){
 view('Recover a web wallet','ENCRYPTED RECOVERY')
 note('Use a GH0ST web backup and its separate code. Never enter recovery words, a social password or an installed wallet password.')
 kitInputs('Check backup',async kit=>{
  view('Check this address','RECOVERY · VERIFIED')
  node('code',kit.address)
  const prior=localStorage.getItem('arq.web.v1.'+kit.address)
  note('Compare with your original address. A new passkey only changes access in this browser. Other copies of this wallet can still sign.')
  action(prior?'Replace this browser’s passkey':'Set up a new passkey',()=>newKey(kit,prior),true)
 })
}
function open(){
 const known=accounts().filter(a=>{try{return !job.profile||load(a).profile===job.profile}catch{return false}})
 view(known.length?'Open your wallet':'Make it yours',job.profile?'SIGNED IN · DEVICE VAULT':'WALLET PASSKEY')
 for(const a of known){
  const v=owned(a)
  action('Unlock '+short(a),async()=>{
   await access(v,()=>{});active()
   view('Connect this wallet?')
   showData(v);action('Connect wallet',()=>finish({address:a}),true)
  },true)
 }
 if(host===previousSigner){
  note(known.length?'Use Wallet activity & recovery to make a kit for signer.arq.fyi.':'No previous wallet found. Use the original browser or restore your encrypted backup at signer.arq.fyi.')
  return
 }
 if(!known.length)note('Used the Netlify signer? In GH0ST Wallet, choose Recovery guide → Open previous wallet.')
 if(!known.length)note('No wallet for this profile in this browser. If you have one on another device, restore it first.')
 note('Your device stores the encrypted wallet. A social login alone cannot restore it. This beta needs a passkey with PRF support.')
 action('Create wallet',()=>newKey(),!known.length)
 action('Restore encrypted backup',restore)
}
async function snapshot(a){
 const r=await fetch('/v1/accounts/'+a,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)})
 const s=await limitedJSON(r)
 check(s.address===a&&s.chain===chain&&s.version==='0'&&isWrappedAsset(s.instant_escrow)&&typeof s.registered==='boolean'&&
  Number.isSafeInteger(s.height)&&s.height>=4&&s.height<Number.MAX_SAFE_INTEGER-60&&
  [s.balance,s.instant_balance,s.nonce].every(x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,38})$/.test(x)),'Cannot verify the network, balance or account policy.')
 s.voters=await checkSnapshot(s)
 return s
}
function receipt(row){
 view(row.status==='Submitted'?'Submission received':'Check before retrying','ARQ · '+row.label)
 note('Transaction ID');node('code',row.tx)
 note('Check the explorer and signed receipt before sending again. A lost response can still mean a completed transfer.')
 const a=node('a','Open explorer ↗');a.href='https://explorer.arq.fyi/#tx/'+row.tx;a.target='_blank';a.rel='noopener noreferrer'
 action('Return to wallet',()=>finish({address:job.from,tx:row.tx}),true)
}
async function review(){
 const {from,to,asset,units}=job
 check(valid(from)&&valid(to)&&to!==from&&['ARQ','wGH0ST'].includes(asset)&&typeof units==='string'&&/^[1-9][0-9]{0,38}$/.test(units)&&BigInt(units)<2n**128n,'Invalid payment.')
 const v=owned(from),s=await snapshot(from)
 const register=!s.registered,wrapped=asset==='wGH0ST',n=BigInt(units),expiry=s.height+60
 const spendable=x=>check(BigInt(wrapped?x.instant_balance:x.balance)>=n+(register?140000n:70000n),'Insufficient balance including maximum fees.')
 spendable(s);unused(from,s.nonce,s.height)
 view(register?'Register signing key':'Review transfer','ARQ MAINNET · '+asset)
 if(register)note('This first signature only registers your public key. Review the payment separately after registration.')
 else{node('strong',money(n)+' '+asset);note('Recipient · compare every character');node('code',to)}
 note('From');node('code',from)
 note('Category 5 · Block '+s.height+' · '+s.voters.length+' of 12 signatures verified')
 note('Maximum fee 0.00007 '+asset+' · Nonce '+s.nonce+' · Valid through block '+expiry)
 action(register?'Register with passkey':'Sign and send',()=>exclusive(from,async()=>{
  const signed=await access(v,async keyFile=>{
   const fresh=await snapshot(from)
   active()
   check(!document.hidden&&fresh.height>=s.height&&fresh.height<expiry&&fresh.nonce===s.nonce&&fresh.registered===s.registered&&owned(from).sealed===v.sealed,'Account changed or review expired. Start again.')
   spendable(fresh);unused(from,s.nonce,fresh.height)
   return signEnvelope({keyFile,chain,sender:from,recipient:to,amount:register?0n:n,nonce:s.nonce,expiry:String(expiry),register:register&&!wrapped,
    wrapped:wrapped?{action:register?'register':'transfer',escrow:'0x'+fresh.instant_escrow}:undefined})
  })
  active()
  const row={tx:signed.id,nonce:s.nonce,expiry,status:'Pending',label:register?'Registration':money(n)+' '+asset}
  reserve(from,row)
  view('Submitting…');node('code',row.tx)
  try{
   const r=await fetch('/v1/transactions',{method:'POST',body:signed.wire,headers:{'Content-Type':'application/octet-stream'},cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(90000)})
   const response=await limitedJSON(r)
   if(response.chain===chain&&response.tx===row.tx&&[true,'true'].includes(response.success)){row.status='Submitted';reserve(from,row)}
  }catch{}
  if(ended)return
  receipt(row)
  if(register&&row.status==='Submitted')action('Review original payment',async()=>{
   const fresh=await snapshot(from)
   check(fresh.registered&&BigInt(fresh.nonce)>BigInt(s.nonce),'Registration still pending. Check again shortly.')
   await review()
  })
 }),true)
 note('Approve only a payment you requested. This site handles the signing key while it is unlocked.')
}
function manage(){
 const v=owned(job.from)
 view('Wallet & recovery')
 node('code',v.address)
 action('Make a new recovery kit',async()=>{
  const kit=await access(v,portable);active();backup(v,kit,false)
 },true)
 note('Existing kits stay valid. Keep your code and file separate.')
 for(const row of historyFor(v.address).slice(0,6))action(row.label+' · '+row.status,()=>receipt(row))
}
async function begin(q){
 check(q&&['open','pay','manage'].includes(q.kind)&&typeof q.id==='string'&&/^[a-f0-9-]{36}$/.test(q.id)&&
  (q.profile===''||valid(q.profile))&&JSON.stringify(q).length<700,'Invalid request.')
 job=Object.freeze(q)
 if(q.kind==='open')open()
 if(q.kind==='manage')manage()
 if(q.kind==='pay')await review()
}
if(location.origin===host&&window.top===window&&parentWindow&&location.href===host+'/'){
 addEventListener('message',e=>{
  if(e.origin!==home||e.source!==parentWindow||ended||e.data?.channel!=='ARQ:request'||job)return
  begin(e.data.job).catch(err=>{view('Request unavailable');note(err.message)})
 })
 parentWindow.postMessage({channel:'ARQ:ready'},home)
 setInterval(()=>{if(!ended&&(parentWindow.closed||Date.now()-started>=maxAge))finish()},1000)
}else{
 view('Open GH0ST Wallet')
 note(host===previousSigner?'To use an existing passkey here, choose Recovery guide → Open previous wallet.':'Start at wallet.arq.fyi to create a wallet, recover an account or approve a payment.')
 const a=node('a','Go to wallet.arq.fyi');a.href=home+'/';a.rel='noopener'}
