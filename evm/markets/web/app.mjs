import {unit,supply,parse,format,quote,swap,validate} from './math.mjs'
import {illustrate} from './art.mjs'
const $=id=>document.getElementById(id)
const mode=document.documentElement.dataset.mode,isDex=mode==='dex'
document.querySelector('[data-link="'+mode+'"]').setAttribute('aria-current','page')
const dex=document.querySelector('[data-link=dex]').href
const dialog=document.querySelector('dialog')
const key='arq-market-preview-1-'+mode
function blank(){return {pairs:[],history:[],balance:100n*unit}}
let state=blank()
try{
 const raw=sessionStorage.getItem(key)
 if(raw)state=JSON.parse(raw,(k,v)=>['inventory','reserve','balance'].includes(k)?BigInt(v):v)
}catch{}
function save(){
 try{sessionStorage.setItem(key,JSON.stringify(state,(_,v)=>typeof v==='bigint'?String(v):v))}catch{}
}
function report(text){$('message').textContent=text}
function pair(ticker,name){
 validate(name,ticker)
 const existing=state.pairs.find(p=>p.ticker===ticker)
 if(existing){if(existing.name!==name)throw Error('Ticker already in this preview.');return existing}
 if(state.pairs.length>=40)throw Error('Reset this preview before creating more pairs.')
 const value={name,ticker,reserve:0n,inventory:supply}
 state.pairs.push(value);return value
}
function drawHistory(){
 const list=$('history');list.replaceChildren()
 const items=isDex?state.history:state.pairs.slice().reverse()
 if(!items.length){
  const p=document.createElement('p')
  p.textContent=isDex?'Try a swap to see your practice trades here.':'Your first pair will appear here with a link to the DEX.'
  list.append(p)
 }
 for(const i of items){
  const row=document.createElement('div');row.className='entry'
  row.textContent=isDex?i:i.name+' · '+i.ticker
  if(!isDex){
   const a=document.createElement('a')
   a.href=dex+'#'+new URLSearchParams({name:i.name,symbol:i.ticker})
   a.textContent='Open DEX ↗';row.append(a)
  }
  list.append(row)
 }
}
function review(title,description,label,apply){
 $('review-title').textContent=title
 $('description').textContent=description
 $('confirm').textContent=label
 $('confirm').onclick=()=>{
  dialog.close()
  try{apply();save();drawHistory()}catch(e){report(e.message)}
 }
 dialog.showModal()
}
$('cancel').onclick=()=>dialog.close()
$('reset').onclick=()=>review('Reset preview?','Removes this tab’s '+(isDex?'swaps and practice balances.':'launches.'),'Reset',()=>{
 state=blank();save();location.replace(location.pathname);location.reload()
})
let pool,buy=true
const graph=illustrate(isDex)
function draft(){
 const ticker=$('symbol').value.toUpperCase()
 $('symbol').value=ticker
 $('ticker').textContent=ticker||'NOVA'
 $('pair').textContent=(ticker||'TOKEN')+' / wGH0ST'
 graph(ticker||'NOVA',0n);report('')
}
$('symbol').oninput=draft
$('launch').onsubmit=e=>{
 e.preventDefault()
 const name=$('name').value.trim(),ticker=$('symbol').value.trim().toUpperCase()
 try{
  validate(name,ticker)
  if(state.pairs.some(p=>p.ticker===ticker)||['NOVA','LUMA'].includes(ticker))throw Error('Ticker already used in this preview.')
  review('Review launch',name+' · '+ticker+' / wGH0ST\n\nAll 1,000,000,000 tokens start in the pool. No creator share. No deposit.\n\nThis creates a practice pair in your browser.','Create preview pair',()=>{
   pair(ticker,name);$('launch').reset();draft();report(ticker+' created. Open your pair below to practice a swap.')
  })
 }catch(err){report(err.message)}
}
function terms(){
 const amount=parse($('pay').value)
 if(amount>(buy?state.balance:supply-pool.inventory))throw Error('Amount exceeds your practice balance.')
 const out=quote(pool,buy,amount)
 const minimum=(out*(10000n-BigInt($('slip').value))+9999n)/10000n
 return {amount,out,minimum}
}
function refresh(){
 const ticker=pool.ticker
 $('ticker').textContent=ticker
 $('sublabel').textContent=format(pool.reserve)+' wGH0ST in pool'
 $('from').textContent=buy?'wGH0ST':ticker
 $('to').textContent=buy?ticker:'wGH0ST'
 $('available').textContent='Balance '+format(buy?state.balance:supply-pool.inventory)
 $('holding').textContent='Balance '+format(buy?supply-pool.inventory:state.balance)
 $('receive').textContent=$('minimum').textContent='—'
 report('');graph(ticker,pool.reserve)
 if(!$('pay').value)return
 try{
  const {out,minimum}=terms()
  $('receive').textContent=format(out)
  $('minimum').textContent=format(minimum)+' '+$('to').textContent
 }catch(e){report(e.message)}
}
$('pay').oninput=$('slip').onchange=refresh
$('max').onclick=()=>{$('pay').value=format(buy?state.balance:supply-pool.inventory);refresh()}
$('switch').onclick=()=>{buy=!buy;$('pay').value=buy?'1':'';refresh()}
$('market').onchange=()=>{pool=state.pairs[$('market').selectedIndex];buy=true;$('pay').value='1';refresh()}
$('dex').onsubmit=e=>{
 e.preventDefault()
 try{
  const {amount,out,minimum}=terms(),selected=pool,direction=buy
  const line=format(amount)+' '+$('from').textContent+' → '+format(out)+' '+$('to').textContent
  review('Review swap',line+'\n\nMinimum '+$('minimum').textContent+'\nPool fee 0.30% included\n\nPractice balances only.','Simulate swap',()=>{
   if(pool!==selected||buy!==direction)throw Error('Pair changed. Review again.')
   const next=swap(pool,buy,amount,minimum)
   Object.assign(pool,next)
   state.balance+=buy?-amount:out
   state.history=[line,...state.history].slice(0,25)
   $('pay').value='';refresh();report('Swap simulated. Practice balances updated.')
  })
 }catch(err){report(err.message)}
}
function loadPair(){
 if(dialog.open)dialog.close()
 let error=''
 pool=pair('NOVA','Nova');pair('LUMA','Luma')
 if(location.hash){
  const params=new URLSearchParams(location.hash.slice(1))
  try{pool=pair(params.get('symbol')||'',params.get('name')||'')}
  catch(e){error=e.message}
 }
 $('market').replaceChildren(...state.pairs.map(p=>new Option(p.ticker+' / wGH0ST',p.ticker)))
 $('market').value=pool.ticker
 buy=true;$('pay').value='1';refresh();report(error);save()
}
if(isDex){loadPair();window.addEventListener('hashchange',loadPair)}else draft()
drawHistory()
async function height(){
 if(document.hidden)return
 try{
  const r=await fetch('https://rpc.arq.fyi/',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(['eth_chainId','eth_blockNumber'].map((method,id)=>({jsonrpc:'2.0',method,id,params:[]}))),signal:AbortSignal.timeout(6500)})
  const data=await r.json(),h=Number(data.find(x=>x.id===1)?.result)
  if(!r.ok||data.find(x=>x.id===0)?.result!=='0x41525101'||!Number.isSafeInteger(h)||h<1)throw Error()
  $('block').textContent='ARQ mainnet · #'+h.toLocaleString('en-US')+' ↗'
 }catch{$('block').textContent='ARQ explorer ↗'}
}
height();setInterval(height,15000)
