import {sculpture} from './field.js'
import {drawMark} from './signatures.js'
const $=id=>document.getElementById(id),model=document.documentElement.dataset.model,gemma=model==='gemma'
const name={'opus-distill':'Opus 4.6 Distill','kimi-distill':'Kimi 2.5 Distill','gpt-distill':'GPT-5.2 High Distill',glm:'GLM-4.7 Flash','glm-open':'Huihui GLM-4.7 Flash',gemma:'Gemma 3 4B',phi:'Phi-4 Mini',huihui:'Huihui Qwen3 4B',dolphin:'Dolphin Mistral 7B'}[model],mobile=matchMedia('(max-width:820px)')
const key='arq-studio-'+model+'-1',input=$('prompt'),body=document.body,now=()=>performance.now()
const make=(tag,text,cls='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el}
let chats=[],active=null,pending=null
try{
 const rows=JSON.parse(sessionStorage.getItem(key)||'[]')
 chats=rows.filter(row=>typeof row.id==='string'&&row.turns?.length&&row.turns.length%2===0&&row.turns.every(t=>typeof t==='string')).slice(0,20)
}catch{}
sculpture($('field'),gemma||model==='opus-distill'||model==='huihui'||model==='glm-open')
document.querySelector('[data-route="'+model+'"]').setAttribute('aria-current','page')
function sidebar(open){
 body.classList.toggle('open',open&&mobile.matches)
 body.classList.toggle('away',!open&&!mobile.matches)
 if(open)activity(false)
}
function activity(open){$('activity').hidden=!open;$('health').setAttribute('aria-expanded',String(open))}
$('health').onclick=()=>activity($('activity').hidden);$('close').onclick=()=>activity(false)
$('collapse').onclick=$('veil').onclick=()=>sidebar(false);$('expand').onclick=()=>sidebar(true)
mobile.onchange=()=>sidebar(!mobile.matches)
for(const id of ['info','privacy','name','notice'])$(id).onclick=()=>$('about').showModal()
$('dismiss').onclick=()=>$('about').close()
function save(){
 try{sessionStorage.setItem(key,JSON.stringify(chats))}catch{warn('Tab storage unavailable. Chats may disappear on refresh.')}
}
function warn(text){$('problem').hidden=!text;$('problem').textContent=text}
function history(){
 const list=$('history');list.replaceChildren()
 for(const item of chats){
  const b=make('button',item.turns[0].slice(0,70),active===item?'active':'')
  b.onclick=()=>select(item);list.append(b)
 }
 if(!chats.length)list.append(make('p','Your chats will appear here.'))
 $('clear').hidden=!chats.length
}
function controls(){
 const bytes=new TextEncoder().encode(input.value).length
 input.style.height='auto';input.style.height=input.scrollHeight+'px'
 $('send').disabled=!pending&&(!input.value.trim()||bytes>4096)
 $('count').textContent=pending?'Generating…':bytes>4096?'Shorten your message':input.value.length>1400?input.value.length+' / 1800':''
}
input.oninput=controls
input.onkeydown=e=>{
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!pending&&!$('send').disabled)$('form').requestSubmit()}
}
function message(user,text){
 const article=make('article','',user?'user':'reply')
 if(!user)article.append(make('small',name))
 const p=make('p',text);article.append(p);$('log').append(article);return p
}
function tools(p,detail=''){
 const line=make('div','','tools'),b=make('button','Copy')
 b.onclick=async()=>{try{await navigator.clipboard.writeText(p.textContent);b.textContent='Copied'}catch{b.textContent='Select text to copy'}setTimeout(()=>b.textContent='Copy',1500)}
 line.append(b,make('span',detail));p.after(line)
}
const enc=new TextEncoder()
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
async function digest(...parts){
 const bytes=parts.map(x=>typeof x==='string'?enc.encode(x):x)
 const joined=new Uint8Array(bytes.reduce((n,x)=>n+x.length,0))
 let i=0;for(const x of bytes){joined.set(x,i);i+=x.length}
 return new Uint8Array(await crypto.subtle.digest('SHA-256',joined))
}
async function track(p,phase,event){
 const label=phase==='reply'?'Reply':'Prompt'
 const a=make('a',label+' · Pending','activity-receipt')
 p.parentElement.append(a)
 if(!event||!/^[a-f0-9]{64}$/.test(event.id)){a.textContent=label+' · No receipt';return}
 a.target='_blank';a.rel='noopener';a.href='https://explorer.arq.fyi/models/#'+event.id
 if(phase==='reply'){
  if(!/^[a-f0-9]{64}$/.test(event.nonce)){a.textContent='Invalid receipt';return}
  const nonce=Uint8Array.from(event.nonce.match(/../g),h=>parseInt(h,16))
  const value=await digest('ARQ_REPLY_V1\0',nonce,p.textContent.trim())
  const id=hex(await digest('ARQ_ACTIVITY_V1\0',model,'\0reply\0',value))
  if(id!==event.id){a.textContent='Reply mismatch';a.removeAttribute('href');return}
 }
 for(let i=0;i<45&&a.isConnected;i++){
  try{
   const r=await fetch('/activity/'+event.id,{cache:'no-store',signal:AbortSignal.timeout(4000)})
   if(r.ok){
    const b=await r.json()
    if(b.receipt===event.id&&Number.isSafeInteger(b.height)&&b.height>=80520){
     a.textContent=label+' · Confirmed #'+b.height
     a.classList.add('landed');pulse()
     return
    }
   }
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,3500))
 }
 a.textContent=label+' · Check receipt ↗'
}
function bottom(){const el=$('thread');el.scrollTop=el.scrollHeight}
const emblem=document.createElement('canvas')
emblem.width=124;emblem.height=88;emblem.setAttribute('aria-hidden','true')
$('name').prepend(emblem)
let turnFrame=0,lastDraw=-100,activityUntil=0
function emblemFrame(now){
 if(document.hidden)return
 const paused=document.documentElement.classList.contains('motion-paused')
 const power=Math.min(1,Math.max(0,(activityUntil-now)/1350))
 if(now-lastDraw>=42||paused){
  lastDraw=now
  drawMark(emblem.getContext('2d'),model,124,88,paused?0:now*.001,paused?0:power)
 }
 if(!paused&&(pending||power>0))turnFrame=requestAnimationFrame(emblemFrame)
}
function pulse(){
 cancelAnimationFrame(turnFrame)
 activityUntil=performance.now()+1550
 turnFrame=requestAnimationFrame(emblemFrame)
}
pulse()
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pulse()})
$('motion').addEventListener('click',pulse)
function busy(on){
 if(on)pulse()
 body.classList.toggle('busy',on)
 $('send').setAttribute('aria-label',on?'Stop generating':'Send message')
 $('send').innerHTML=on?'■':'<svg><use href="#arrow"/></svg>'
 $('motion').hidden=!!active||on
 controls()
}
function select(row){
 if(pending){pending.abort();pending=null}
 active=row;warn('');input.value='';busy(false)
 body.classList.toggle('talking',!!row);$('thread').hidden=!row
 $('log').replaceChildren()
 if(row)row.turns.forEach((t,i)=>{const p=message(i%2===0,t);if(i%2)tools(p)
  const proof=row.events?.[i]
  if(proof)track(p,i%2?'reply':'prompt',proof)})
 if(mobile.matches)sidebar(false)
 history();bottom();resetStats()
 if(!mobile.matches)input.focus()
}
for(const b of document.querySelectorAll('.new'))b.onclick=()=>select(null)
$('clear').onclick=()=>{if(confirm('Clear all '+name+' chats from this tab?')){chats=[];select(null);save()}}
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!$('about').open){e.preventDefault();select(null)}
 if(e.key==='Escape'){activity(false);if(mobile.matches)sidebar(false)}
})
const starters=gemma?[
 ['Explore space','Why does the Moon look different every night? Explain in four short sentences.'],
 ['Write a story','Write a 100-word story about finding a clock on the ocean floor.'],
 ['Brainstorm','Give me three unusual ideas for a weekend science project.']
]:[
 ['Solve a puzzle','Four people need to cross a bridge at night. Give me a short logic puzzle and let me try it first.'],
 ['Explain code','Show a tiny Python function that counts words. Explain each line.'],
 ['Talk numbers','If 8 out of 12 votes are required, what happens when four people are away?']
]
for(const [title,msg] of starters){
 const el=make('button',title);el.onclick=()=>{input.value=msg;controls();input.focus()};$('starters').append(el)
}
const bars=Array.from({length:32},()=>make('i',''))
$('graph').append(...bars)
function resetStats(){
 $('phase').textContent='Waiting for a prompt'
 for(const k of ['latency','elapsed','tokens'])$(k).textContent='—'
 bars.forEach(b=>b.style.height='3%')
}
function health(ok){
 $('status').textContent=ok?'Online':'Unavailable'
 $('health').classList.toggle('live',ok)
}
async function check(){
 if(document.hidden||pending)return
 try{
  const r=await fetch('./status',{signal:AbortSignal.timeout(6000),cache:'no-store'})
  health(r.ok&&(await r.json()).model===model)
 }catch{health(false)}
}
function turnsFor(query){
 let list=[...(active?.turns.slice(-8)||[]),query]
 while(list.length>1&&new TextEncoder().encode(JSON.stringify(list)).length>30000)list=list.slice(2)
 return list
}
$('form').onsubmit=async e=>{
 e.preventDefault()
 if(pending){pending.abort();return}
 const query=input.value.trim()
 if(!query||$('send').disabled)return
 const control=new AbortController(),start=now(),thread=$('thread')
 pending=control;warn('');resetStats();input.value='';busy(true)
 body.classList.add('talking');thread.hidden=false
 const question=message(true,query);const p=message(false,'')
 p.parentElement.classList.add('typing');bottom()
 let last=start,first=0,chars=0,text='',reason='',end=null
 const seconds=ms=>(ms/1000).toFixed(1)+' s'
 $('phase').textContent='Reading prompt'
 const timer=setInterval(()=>{
  if(pending!==control)return
  $('elapsed').textContent=seconds(now()-start)
  const b=bars.shift();bars.push(b);$('graph').append(b);b.style.height=Math.min(100,3+chars*3)+'%';chars=0
 },240)
 const limit=setTimeout(()=>control.abort('timeout'),(model.startsWith('glm')||model.endsWith('-distill'))?220000:155000)
 try{
  const res=await fetch('./chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turns:turnsFor(query)}),signal:control.signal})
  if(!res.ok){
   reason=res.status===429?'Busy right now. Wait a few seconds and try again.':res.status===400||res.status===413?'Please shorten your message.':'The model is unavailable. Try again shortly.'
   throw Error()
  }
  health(true)
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf=''
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if(pending!==control)return
   buf+=value
   const lines=buf.split('\n');buf=lines.pop()
   for(const line of lines){
    if(!line)continue
    const row=JSON.parse(line)
    if(typeof row.text!=='string'||end)throw Error()
    if(row.begin&&!row.done){
     track(question,'prompt',row.begin)
     if(model.endsWith('-distill'))$('phase').textContent='Preparing answer'
    }
    if(!first&&row.text.trim()){first=now();$('latency').textContent=seconds(first-start);$('phase').textContent='Generating'}
    const sticky=thread.scrollHeight-thread.scrollTop-thread.clientHeight<76
    chars+=row.text.length;text+=row.text;p.textContent=text.trimStart()
    if(sticky)bottom()
    if(row.done)end=row
   }
  }
  if(!end||!text.trim())throw Error()
 }catch{
  if(control.signal.reason==='timeout')reason='Time limit reached.'
  else if(control.signal.aborted)reason='Stopped.'
  else if(!reason)reason='Reply interrupted. Please try again.'
 }finally{
  clearTimeout(limit);clearInterval(timer)
  if(pending===control){
   pending=null;last=now()
   $('elapsed').textContent=seconds(last-start)
   $('phase').textContent=reason?'Interrupted':end.limit?'Output limit':'Complete'
   $('tokens').textContent=end?.tokens??'—'
   p.parentElement.classList.remove('typing')
   if(text.trim()){
    const clean=text.trim()
    p.textContent=clean
    tools(p,reason||(end.limit?'Output limit · ':'')+seconds(last-start)+(end.tokens?' · '+end.tokens+' tokens':''))
    if(!reason){
     active=active||{id:crypto.randomUUID(),turns:[]}
     track(p,'reply',end.receipt)
     active.events=[...(active.events||Array(active.turns.length).fill(null)),end.begin,end.receipt].slice(-40)
     active.turns=[...active.turns,query,clean].slice(-40)
     chats=[active,...chats.filter(c=>c.id!==active.id)].slice(0,20)
     save();history()
    }
   }else{
    p.parentElement.previousElementSibling.remove();p.parentElement.remove()
    if(!active){body.classList.remove('talking');thread.hidden=true}
    if(!input.value)input.value=query
   }
   if(reason)warn(reason)
   else if(end.limit)warn('Reply reached 384 tokens. Ask to continue for more.')
   busy(false)
   if(thread.scrollHeight-thread.scrollTop-thread.clientHeight<125)bottom()
   if(!mobile.matches)input.focus()
  }
 }
}
select(chats[0]||null);check()
setInterval(check,30000)
document.addEventListener('visibilitychange',check)
