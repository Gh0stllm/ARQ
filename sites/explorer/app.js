import {badge} from './models/signatures.js'
import {amount,readWindow,transactionCount,payloadRecords,isTransactionId} from './monitor.mjs'
import {types,kindOf,feeUnit,eventName,modelNames} from './kinds.mjs'
import {updateStage,gallery} from './motion.js'

const $=id=>document.getElementById(id)
const clock=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
const node=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(cls)n.className=cls
  return n
}
const link=(href,text,cls)=>{const a=node('a',text,cls);a.href=href;return a}
const set=(id,s)=>{if($(id).textContent!==s)$(id).textContent=s}
let blocks=[],snapshot=[],target=5,held=false,paused=false,tip,proofHeight=0,connected=false,hint
let failures=0,timer,generation=0,pending,seen=0,interval
const label=b=>b.ai_activity?.length?eventName(b)+' · Activity':types[kindOf(b)][0]
const timestamp=b=>Number.isFinite(b?.proposed_at_unix)?b.proposed_at_unix:null
const delta=(b,prev)=>timestamp(b)&&timestamp(prev)?(timestamp(b)-timestamp(prev)).toFixed(2)+' s':'—'
const theme=(n,b)=>{n.style.setProperty('--kind',types[kindOf(b)][1]);return n}
const abbrev=x=>x.slice(0,9)+'…'+x.slice(-6)
async function rpc(path,signal){
  const timeout=AbortSignal.timeout(10000)
  const r=await fetch('/v1'+path,{cache:'no-store',credentials:'omit',signal:signal?AbortSignal.any([signal,timeout]):timeout})
  if(!r.ok)throw Object.assign(Error('RPC unavailable'),{status:r.status})
  return r.json()
}
function latestProof(height,id){
  if(!Number.isSafeInteger(height)||height<=proofHeight||!isTransactionId(id))return
  proofHeight=height
  for(const a of document.querySelectorAll('.last-qwen')){
    a.hidden=false;a.href='/qwen/#receipt/'+id;a.replaceChildren(node('i'),'Qwen proof · #'+height+' ↗')
  }
}
rpc('/qwen/latest').then(r=>latestProof(r.height,r.receipt)).catch(()=>{})
function tiles(){
  const data=blocks.slice(-10),strip=$('strip')
  const wanted=new Set(data.map(b=>String(b.height)))
  for(const a of [...strip.children])if(!wanted.has(a.dataset.h))a.remove()
  for(const b of data){
    if(strip.querySelector('[data-h="'+b.height+'"]'))continue
    const a=theme(link('#block/'+b.height,null,'tile'),b)
    a.dataset.h=b.height
    const n=transactionCount(b)
    a.title=label(b)+' · #'+b.height
    a.setAttribute('aria-label',a.title)
    const icon=node('span',null,'mini')
    // Encode the body fingerprint in a small mirrored dot pattern.
    const id=b.body_id||b.tx||b.root||''
    for(let i=0;i<25;i++){
      const dot=node('i'),col=i%5
      if(parseInt(id[5*Math.floor(i/5)+Math.min(col,4-col)],16)>6||i===12)dot.className='ink'
      icon.append(dot)
    }
    a.append(icon,node('b','#'+b.height),node('small',kindOf(b).startsWith('qwen')?'Qwen':kindOf(b)==='gpt2-inference'?'GPT-2':(n??'—')+' tx'))
    strip.append(a)
  }
}
function recent(){
  const filter=$('filter').value,container=$('rows')
  const old=new Map([...container.children].map(n=>[+n.dataset.height,n]))
  const items=snapshot.slice(-25).filter(b=>{
    const k=kindOf(b)
    return filter==='all'||types[k][2]===filter||filter==='payment'&&k.startsWith('qwen')
  })
  const keep=new Set(items.map(b=>b.height))
  for(const [height,n] of old)if(!keep.has(height))n.remove()
  for(const b of items){
    if(old.has(b.height))continue
    const row=theme(node('div',null,'row'),b)
    row.dataset.height=b.height
    const play=node('button','▷','play')
    play.title='Preview '+label(b);play.setAttribute('aria-label',play.title);play.onclick=()=>gallery(kindOf(b),b)
    const action=node('span',null,'activity')
    action.append(play,link('#block/'+b.height,label(b)))
    const stamp=node('time',timestamp(b)?clock.format(1000*timestamp(b)):'—')
    if(timestamp(b))stamp.title=new Date(1000*timestamp(b)).toLocaleString()
    const fee=amount(b.fee,feeUnit(b))
    row.append(link('#block/'+b.height,'#'+b.height),action,node('span',String(transactionCount(b)??'—')),stamp,node('span',fee,'fee'))
    container.prepend(row)
  }
  $('empty-feed').hidden=!!items.length
  if(!items.length)set('empty-feed','No matches in the last 25 blocks.')
}
function payload(){
  if(!tip||held)return
  const panel=$('payload-content')
  if(panel.contains(document.activeElement))return
  panel.replaceChildren(link('#block/'+tip.height,'Block #'+tip.height+' ↗','blockref'))
  const records=payloadRecords(tip)
  for(const tx of records.slice(0,3)){
    const n=link('#tx/'+tx.tx,null,'tx-link')
    n.title=tx.tx
    n.append(node('span',abbrev(tx.tx)),node('b',tx.action==='transfer'?amount(tx.amount,tx.asset||'ARQ'):label(tx)))
    panel.append(n)
  }
  if(!records.length)panel.append(node('p',transactionCount(tip)===0?'No transactions':'Open block for details'))
  if(transactionCount(tip)>3)panel.append(link('#block/'+tip.height,'All '+transactionCount(tip)+' transactions ↗','more'))
  if(tip.action==='gpt2-inference')panel.append(link('#ai/runs/'+tip.height,'Inspect GPT-2 run ↗','more'))
  const step=tip.qwen_execution
  if(step&&isTransactionId(step.request))panel.append(link('/qwen/runs.html#'+step.request,'Qwen · '+(step.cursor+step.count)+' tokens ↗','more'))
  if(tip.model_archive)panel.append(link('/models/','Weight part '+(tip.model_archive.part+1)+' / '+tip.model_archive.parts+' ↗','more'))
  if(tip.ai_activity?.length){
    const seen=new Set()
    for(const event of tip.ai_activity){
      if(seen.has(event.model)||!Object.hasOwn(modelNames,event.model))continue
      seen.add(event.model)
      const n=tip.ai_activity.filter(e=>e.model===event.model).length
      const item=link('/models/#'+event.id,modelNames[event.model]+' · '+n+(n===1?' event':' events')+' ↗','more')
      item.prepend(badge(event.model,38))
      panel.append(item)
    }
    return
  }
  const root=tip.qwen?.receipts?.[0]
  if(isTransactionId(root))panel.append(link('/qwen/#receipt/'+root,'View receipt ↗','more'))
}
function pauseLabel(){
  const diff=(tip?.height||0)-(snapshot.at(-1)?.height||0)
  set('pause',paused?diff>0?'Resume (+'+diff+')':'Resume':'Pause')
  $('pause').setAttribute('aria-pressed',String(paused));$('pause').disabled=!tip
}
$('filter').onchange=recent
$('pause').onclick=()=>{paused=!paused;if(!paused){snapshot=blocks;recent()}pauseLabel()}
$('hold').onclick=()=>{
  held=!held;$('hold').setAttribute('aria-pressed',String(held));set('hold',held?'Resume':'Hold');payload()
}
$('payload-content').onfocusout=()=>setTimeout(payload,0)
function update(){
  const age=timestamp(tip)?Math.max(0,Date.now()/1000-timestamp(tip)):null
  set('elapsed',age==null?'—':Math.floor(age)+' s ago')
  const stale=tip&&performance.now()-seen>target*2500
  const state=!connected?failures?'Retrying':'Connecting':stale?'Delayed':'Live'
  if($('connection').textContent!==state){
    set('connection',state);document.body.dataset.link=state.toLowerCase()
    updateStage(tip,hint,target,state==='Live')
  }
}
function display(){
  const k=kindOf(tip)
  $('tip').href='#block/'+tip.height;set('tip',String(tip.height))
  $('kind-link').href=k==='gpt2-inference'?'#ai/runs/'+tip.height:'#block/'+tip.height
  set('block-name',label(tip));theme($('kind-link'),tip)
  set('count',String(transactionCount(tip)??'—'))
  set('delta',delta(tip,blocks.at(-2)))
  tiles();payload()
  if(!paused){snapshot=blocks;recent()}
  pauseLabel()
  for(const b of blocks){
    if(b.qwen?.receipts?.length){
      const id=b.qwen.receipts.find(id=>!b.ai_activity?.some(e=>e.id===id))
      if(id)latestProof(b.height,id)
    }
    if(b.action==='gpt2-inference'&&b.height>=61486){
      const a=document.querySelector('.run-link')
      a.href='#ai/runs/'+b.height;a.replaceChildren(node('i'),'GPT-2 · #'+b.height+' ↗')
    }
  }
  window.dispatchEvent(new CustomEvent('arq-blocks',{detail:blocks}))
}
async function poll(epoch){
  if(document.hidden||epoch!==generation)return
  pending=new AbortController()
  try{
    const get=path=>rpc(path,pending.signal),status=await get('/status')
    const all=await readWindow(get,blocks,status.height)
    if(epoch!==generation)return
    const changed=tip?.height!==all.at(-1)?.height
    if(changed){
      blocks=all;tip=blocks.at(-1);seen=performance.now()
      display()
    }
    if(Number.isFinite(status.idle_block_target_seconds)&&status.idle_block_target_seconds>0)target=status.idle_block_target_seconds
    set('target',target+' s')
    hint=status.pending_ai;connected=true;failures=0
    update();updateStage(tip,hint,target,document.body.dataset.link==='live')
  }catch{
    if(epoch!==generation)return
    failures++;connected=false;hint=null;update()
    if(!tip)set('empty-feed','RPC unavailable. Retrying…')
  }finally{
    if(epoch===generation&&!document.hidden)timer=setTimeout(()=>poll(epoch),Math.min(25000,900*2**Math.min(failures,5)))
  }
}
function restart(){
  generation++;clearTimeout(timer);clearInterval(interval);pending?.abort()
  if(!document.hidden){update();interval=setInterval(update,500);poll(generation)}
}
document.addEventListener('visibilitychange',restart)
window.addEventListener('online',restart)
window.addEventListener('pageshow',e=>{if(e.persisted)restart()})
const apps=$('apps')
document.addEventListener('click',e=>{if(!apps.contains(e.target))apps.open=false})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape')apps.open=false
  if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!['TEXTAREA','INPUT','SELECT'].includes(e.target.tagName)&&!$('catalog').open){
    e.preventDefault();$('search-input').focus()
  }
})
let lookup;
const input=$('search-input'),message=$('search-message');
function searchReset(){lookup?.abort();lookup=null;message.hidden=true;}
input.addEventListener('input',searchReset);
window.addEventListener('hashchange',event=>{
  // A hashchange from a previous search can be delivered after the next submission.
  if(lookup && event.newURL === lookup.startURL && event.newURL===location.href)return;
  searchReset();
});
$('search-form').addEventListener('submit',async event=>{
  event.preventDefault();searchReset();const query=input.value.trim().toLowerCase().replace(/^#/,'');
  const notice=text=>{message.textContent=text;message.hidden=false;};
  if(/^[1-9]\d{0,14}$/.test(query)){location.hash='block/'+query;return;}
  if(/^0x(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(query)){location.hash='evm/'+query;return;}
  if(!/^[0-9a-f]{64}$/.test(query)){notice('Enter a block height, a native ID, or a 0x EVM address or hash.');return;}
  const controller=new AbortController();controller.startURL=location.href;lookup=controller;notice('Looking up identifier…');
  try{
    const step=await rpc('/inference/'+query+'-0',controller.signal).catch(()=>null)
    if(step?.request===query&&!controller.signal.aborted){location.href='/qwen/runs.html#'+query;return}
    const proof=await rpc('/qwen/'+query,controller.signal)
    if(proof.receipt===query&&!controller.signal.aborted){
      const batch=await rpc('/blocks/'+proof.height,controller.signal)
      if(!controller.signal.aborted)location.href=batch.ai_activity?.some(e=>e.id===query)?'/models/#'+query:'/qwen/#receipt/'+query
      return
    }
  }catch{if(controller.signal.aborted)return}
  let type='tx';
  try{await rpc('/transactions/'+query,controller.signal);}
  catch(error){if(controller.signal.aborted)return;if(error.status!==404){notice('Lookup unavailable. Please try again.');return;}type='address';}
  if(!controller.signal.aborted){message.hidden=true;location.hash=type+'/'+query;}
});
restart();
