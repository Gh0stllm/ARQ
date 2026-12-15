import {getAddress,keccak256,id,toBeHex,ZeroAddress} from 'ethers'
import {factory,market} from '../compile.mjs'
import {activation,factoryAddress,lumaAddress} from '../release.mjs'
import {parse,format,validate} from './math.mjs'
import {fundedAddress,legacyHistory} from '../luma-config.mjs'
import {verifyPool} from '../funded.mjs'
import {launchBoard} from './board.mjs'
import {illustrate} from './art.mjs'
const $=id=>document.getElementById(id),dex=document.documentElement.dataset.mode==='dex'
const show=illustrate(dex),form=$(dex?'dex':'launch'),submit=form.querySelector('.action')
const tell=s=>{$('message').textContent=s}
const fail=reason=>{throw Error(reason)}
const post=async body=>{
 const r=await fetch('https://rpc.arq.fyi/',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
  redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9500),body:JSON.stringify(body)})
 if(!r.ok)fail('RPC unavailable. Refresh before continuing.')
 return r.json()
}
const rpc=async(method,params=[])=>{
 const msg=await post({method,params,jsonrpc:'2.0',id:1})
 if(msg.error||msg.id!==1||msg.result==null)fail('Unable to verify this request on ARQ. Check the amount and refresh.')
 return msg.result
}
const call=async(to,c,name,args=[])=>{
 const out=await rpc('eth_call',[{to,data:c.abi.encodeFunctionData(name,args)},'latest'])
 return c.abi.decodeFunctionResult(name,out)[0]
}
async function pin(to,c){
 if(keccak256(await rpc('eth_getCode',[to,'latest']))!==c.hash)fail('Contract verification failed.')
}
const policy='0x41525101000000000000000000000000000000fb'
async function network(){
 const [chain,h]=await Promise.all([rpc('eth_chainId'),rpc('eth_blockNumber')])
 if(chain!=='0x41525101'||BigInt(h)<BigInt(activation)||!factoryAddress)fail('Markets unavailable.')
 if(await rpc('eth_call',[{to:policy,data:toBeHex(0,32)},'latest'])!==toBeHex(0,32))fail('Network policy unavailable.')
 await pin(factoryAddress,factory)
 $('block').textContent='ARQ mainnet · #'+BigInt(h).toLocaleString('en-US')+' ↗'
}
const pad=(name,...params)=>call(factoryAddress,factory,name,params)
const pool=(to,name,...params)=>call(to,market,name,params)
let buying=true,pairs=[],timer,serial=0,confirmed=null
const report=err=>tell(err.message?.length<135?err.message:'Unable to verify the latest market. Refresh and try again.')
function clear(){
 serial++
 confirmed=null
 submit.disabled=true
 $('minimum').textContent=$('receive').textContent='—'
 clearTimeout(timer)
}
async function refresh(){
 clear()
 const n=serial
 $('ticker').replaceChildren()
 const item=pairs.find(p=>p.market===$('market').value)
 if(!item)return
 const {ticker,market:to}=item
 $('ticker').textContent=ticker
 if(to===lumaAddress||item.seeded)$('ticker').prepend(logo())
 if(to===lumaAddress){
  $('sublabel').textContent='Legacy LUMA · Read only'
  tell('This address is retired from the DEX. See the original launch below.')
  return
 }
 $('from').textContent=buying?'wGH0ST':ticker
 $('to').textContent=buying?ticker:'wGH0ST'
 $('available').textContent='Wallet balance checked at review'
 $('holding').textContent=item.seeded?'LUMA V2 · Uncapped · 0.30% fee included':'0.30% pool fee included'
 tell('')
 try{
  const amount=parse($('pay').value)
  if(!amount)fail('Enter a positive amount.')
  const bps=$('slip').value
  const [out,reserve]=await Promise.all([pool(to,'quote',buying,amount),pool(to,'reserve')])
  if(n!==serial)return
  const floor=(out*(10000n-BigInt(bps))+9999n)/10000n
  $('receive').textContent=format(out)
  $('minimum').textContent=format(floor)+' '+$('to').textContent
  $('sublabel').textContent=format(reserve)+' wGH0ST in reserve'
  show(ticker,reserve)
  confirmed={action:buying?'buy':'sell',amount:format(amount),market:to,ticker,bps,floor:String(floor)}
  submit.disabled=false
 }catch(e){if(n===serial)report(e)}
}
function logo(){
 const img=new Image(36,36)
 img.src='/assets/luma.png';img.alt='Luma';img.className='token-logo'
 return img
}
async function registry(count,known=[]){
 const pairs=[]
 if(count<known.length)fail('Registry changed.')
 if(count>8)fail('Unexpected market count.')
 for(let i=0;i<count;i++){
  if(known[i]){pairs.push(known[i]);continue}
  const to=getAddress(await pad('markets',i))
  await pin(to,market)
  const [ticker,name]=await Promise.all([pool(to,'symbol'),pool(to,'name')])
  validate(name,ticker)
  if(await pad('marketOf',id(ticker))!==to)fail('Market registry mismatch.')
  if(to===lumaAddress&&(name!=='Luma'||ticker!=='LUMA'))fail('Luma identity mismatch.')
  const seeded=Boolean(to===lumaAddress&&fundedAddress)
  if(seeded)await verifyPool(rpc,fundedAddress)
  pairs.push({ticker,name,market:seeded?fundedAddress:to,seeded})
 }
 return pairs
}
async function load(){
 clear()
 tell('Checking contracts on ARQ…')
 await network()
 const legacy=document.createElement('p'),historyLink=document.createElement('a')
 historyLink.textContent='Original launch ↗'
 historyLink.href=legacyHistory
 const old=document.createElement('code')
 old.className='asset-id';old.textContent=lumaAddress
 legacy.append('Legacy LUMA · ',historyLink,old)
 if(!dex){
  launchBoard({rpc,post,registry,logo,onCount:count=>{
   submit.disabled=count>=8
   tell(count===8?'All eight markets are in use.':(8-count)+' of 8 market slots available.')
  }})
  return
 }
 const count=Number(await pad('count'))
 pairs=await registry(count)
 $('market').replaceChildren(...pairs.map(p=>new Option((p.seeded?'LUMA V2':p.ticker)+' / wGH0ST',p.market)))
 for(const p of pairs){
  const row=document.createElement('div'),link=document.createElement('a')
  row.className='entry';row.textContent=p.name+' · '+p.ticker
  link.href='https://dex.arq.fyi/#'+p.market;link.textContent='View pair ↗'
  if(p.market===lumaAddress)continue
  if(p.seeded){row.textContent='LUMA V2';row.prepend(logo());link.textContent='View pair ↗'}
  row.append(link);$('history').append(row)
  const contract=document.createElement('code')
  contract.className='asset-id'
  contract.textContent=p.market
  $('history').append(contract)
  if(p.seeded){
   const download=document.createElement('a')
   download.download='LUMA.png';download.href='/assets/luma.png'
   download.textContent='Download LUMA logo ↓';download.className='asset-download'
   $('history').append(download)
  }
 }
 if(lumaAddress&&dex)$('history').append(legacy)
 if(!count)$('history').textContent='Waiting for the first launch.'
 tell('')
 const raw=location.hash.slice(1)
 const target=(raw?getAddress(raw):fundedAddress||lumaAddress)
 if(lumaAddress&&target.toLowerCase()===lumaAddress.toLowerCase()){
  form.style.display='none'
  $('ticker').textContent='Legacy LUMA'
  $('sublabel').textContent='Read only'
  tell(fundedAddress?'Legacy LUMA. Choose the new pair below to trade.':'Legacy LUMA. Trading here is closed while the replacement awaits verification.')
  return
 }
 if(target&&!pairs.some(p=>p.market===target))fail('This pair is unavailable.')
 if(target)$('market').value=target
 if(!count){tell('No markets yet. Create the first token on Launchpad.');return}
 await refresh()
}
$('max').hidden=true
$('reset').textContent='Refresh'
$('reset').onclick=()=>location.reload()
if(!dex){
 const field=$('symbol'),name=$('name'),hint=$('availability')
 let manual=false,version=0,pause
 const update=()=>{
  const n=++version
  clearTimeout(pause)
  if(!manual)field.value=name.value.replace(/[^a-z0-9]/gi,'').replace(/^[0-9]+/,'').slice(0,8)
  field.value=field.value.toUpperCase()
  const t=field.value
  $('pair').textContent=(t||'TOKEN')+' / wGH0ST'
  $('ticker').textContent=t||'ARQ';show(t,0n)
  hint.textContent=''
  if(!t)return
  try{validate(name.value.trim()||'Token',t)}catch(e){hint.textContent=e.message;return}
  hint.textContent='Checking '+t+'…'
  pause=setTimeout(async()=>{
   try{
    const addr=await pad('marketOf',id(t))
    if(n===version)hint.textContent=addr===ZeroAddress?t+' is available':t+' is taken. Choose another ticker.'
   }catch{if(n===version)hint.textContent='Wallet will recheck the ticker.'}
  },450)
 }
 name.oninput=update
 field.oninput=()=>{manual=true;update()}
 const edit=new URLSearchParams(location.hash.slice(1))
 if(edit.get('edit')==='launch'){
  try{
   validate(edit.get('name')||'',edit.get('ticker')||'')
   manual=true;name.value=edit.get('name');field.value=edit.get('ticker');update()
   history.replaceState(null,'','#launch');form.scrollIntoView({block:'center'})
  }catch{}
 }
}
$('pay').oninput=()=>{clear();timer=setTimeout(refresh,350)}
$('market').onchange=$('slip').onchange=refresh
$('switch').onclick=()=>{buying=!buying;refresh()}
form.onsubmit=async e=>{
 e.preventDefault()
 if(submit.disabled)return
 const current=confirmed
 submit.disabled=true
 try{
  await network()
  let request
  if(dex){
   if(!current||current!==confirmed)fail('Review the current quote.')
   request=current
  }else{
   const name=$('name').value.trim(),ticker=$('symbol').value.toUpperCase()
   validate(name,ticker)
   if(await pad('marketOf',id(ticker))!==ZeroAddress)fail('This ticker is taken.')
   if(await pad('count')>=8n)fail('All eight launch slots are filled.')
   if(name!==$('name').value.trim()||ticker!==$('symbol').value.toUpperCase())fail('Token changed. Continue again.')
   request={action:'launch',name,ticker}
  }
  location.assign('https://signer.arq.fyi/protected/#'+new URLSearchParams(request))
 }catch(e){report(e);submit.disabled=dex&&!confirmed}
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
if(dex)window.addEventListener('hashchange',()=>location.reload())
load().catch(e=>{report(e);if(!dex){$('feed').textContent='Markets unavailable. Refresh to retry.';$('sync').onclick=()=>location.reload()}})
