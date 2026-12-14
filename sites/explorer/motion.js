import {types,kindOf,color,cat5} from './kinds.mjs'
import {roster} from './network/roster.mjs'
import {createLattice} from './lattice.js'
import {transactionCount} from './monitor.mjs'

const $=id=>document.getElementById(id)
const visual=$('lattice'),stage=$('live-stage'),dialog=$('catalog'),toggle=$('motion-toggle')
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const draw=createLattice(visual),preview=createLattice($('demo'))
let paused=reduce.matches,block,kind='block',pending=null,arrived=0,started=0,elapsed=0
let active=false,duration=5000,example='transfer-batch',lastPaint=0,request=0,visible=true
const seats=[]
function layout(count){
  if(seats.length===count)return
  $('seat-lights').replaceChildren()
  seats.length=0
  $('seat-lights').classList.toggle('expanded',count===12)
  for(let i=0;i<count;i++){
  const s=document.createElement('span')
  s.textContent='V'+i;$('seat-lights').append(s)
  seats.push(s)
  }
}
const set=(id,s)=>{if($(id).textContent!==s)$(id).textContent=s}
const drawSeats=(age)=>{
  const signed=roster(block)?.seats??[]
  for(let i=0;i<seats.length;i++){
    const ix=signed.indexOf(i)
    seats[i].classList.toggle('lit',ix>=0&&(paused||age>180+ix*125))
    seats[i].title=ix>=0?'Signature recorded':'Signature unavailable'
  }
}
function paint(now){
  request=0
  if(document.hidden)return
  const still=paused||!active
  if(!paused&&(dialog.open||visible&&active))request=requestAnimationFrame(paint)
  if(now-lastPaint<32 && request)return
  lastPaint=now
  if(dialog.open){
    preview(example,paused?1:now/1000,1,0,3)
    return
  }
  const age=now-arrived,progress=still?1:Math.min(1,(now-started)/duration)
  const phase=pending?.kind==='gpt2'?'gpt2':pending?.kind
  const current=phase||kind
  const signal=$('ai-signal'),isAI=kind.startsWith('qwen')||kind==='gpt2-inference'
  signal.hidden=!(phase||isAI&&block&&active&&age<2300)
  if(!signal.hidden){
    set('ai-signal',(current==='gpt2'?'GPT-2 inference':types[current][0])+' · #'+(pending?.height||block.height)+(phase?' · Voting':' · Confirmed'))
  }
  stage.style.setProperty('--tone',color(current==='gpt2'?'gpt2-inference':current))
  set('formation-state',!block?'Loading history':phase?'':!active?'Last confirmed':age<1050?'Confirmed · #'+block.height:progress<1?'Forming · #'+(block.height+1):'Awaiting block')
  drawSeats(age)
  $('sweep').style.transform='scaleX('+progress+')'
  if(visible)draw(current==='gpt2'?'gpt2-inference':current,still?1:now/1000,still||age<1100?1:Math.min(1,.18+progress*.91),still?0:Math.max(0,1-age/1150),block?transactionCount(block):1,roster(block)?.seats??[])
}
function refresh(){
  cancelAnimationFrame(request);lastPaint=-100;paint(performance.now())
}
export function updateStage(b,hint,target,live){
  active=live
  duration=target*1000
  if(b&&b.height!==block?.height){
    const now=performance.now()
    arrived=block?now:now-3000
    started=now
    block=b;kind=kindOf(b)
    const r=roster(b)
    layout(r?.count??0)
    set('proof-line',r?'Category 5 · '+r.seats.length+' of '+r.count+' signed':'Vote details unavailable')
    $('certificate').href='/v1/blocks/'+b.height+'/finality/certificate.bin'
    $('certificate').hidden=!cat5(b)
  }
  pending=live&&b&&hint?.height===b.height+1&&['qwen','gpt2'].includes(hint.kind)?hint:null
  refresh()
}
function motion(value){
  paused=value;document.body.classList.toggle('motion-off',paused)
  toggle.title=paused?'Resume motion':'Pause motion'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.textContent=paused?'▶':'Ⅱ'
  refresh()
}
toggle.onclick=()=>motion(!paused)
reduce.onchange=()=>motion(reduce.matches)
new IntersectionObserver(([e])=>{visible=e.isIntersecting;refresh()}).observe(visual)
new ResizeObserver(refresh).observe(visual)
document.addEventListener('visibilitychange',refresh)
motion(paused)

export function gallery(type,record){
  example=type
  const [name,tone,,description]=types[type]
  dialog.style.setProperty('--tone',tone)
  set('example-name',name);set('example-description',description)
  const a=$('example-link')
  const href=record?'#block/'+record.height:({
    'gpt2-inference':'#ai/runs','gpt2-archive':'#block/59218',qwen:'/qwen/','qwen-step':'/qwen/runs.html','qwen-model':'/qwen/runs.html#model',deploy:'#block/59184'
  })[type]
  a.hidden=!href
  if(href){a.href=href;a.textContent=record?'View block #'+record.height+' ↗':type==='qwen'?'Verify a receipt ↗':type==='gpt2-inference'?'Confirmed runs ↗':'View example ↗'}
  for(const button of $('choices').children)button.setAttribute('aria-pressed',String(button.dataset.type===type))
  if(!dialog.open)dialog.showModal()
  refresh()
}
for(const [type,[name,tone]] of Object.entries(types)){
  if(type==='block')continue
  const button=document.createElement('button')
  button.dataset.type=type;button.textContent=name;button.style.setProperty('--chip',tone)
  button.onclick=()=>gallery(type)
  $('choices').append(button)
}
$('gallery').onclick=()=>gallery(kind,block)
$('close').onclick=$('example-link').onclick=()=>dialog.close()
dialog.addEventListener('close',refresh)
window.addEventListener('hashchange',()=>dialog.close())
