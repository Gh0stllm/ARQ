import { seal } from './crypto.mjs'
const $ = id => document.getElementById(id)
const shared=location.origin==='https://ai.arq.fyi'
const model=shared?/^\/(qwen|gemma|phi)\/private\.html$/.exec(location.pathname)?.[1]:location.hostname.split('.')[0]
const name = {qwen:'Qwen3 1.7B',gemma:'Gemma 3 4B',phi:'Phi-4 Mini'}[model]
if (!name || (!shared && location.origin !== 'https://' + model + '.arq.fyi') || !isSecureContext || !crypto.getRandomValues) {
  $('state').textContent='Encrypted chat unavailable on this origin.'
  throw Error('Unsupported origin')
}
document.body.dataset.model=model
document.title = name + ' · Private · ARQ'
$('tag').textContent=name + ' / Private beta'
$('name').textContent=name
if(model==='qwen') $('public').textContent='Public ↗'
const limit=model==='qwen'?512:4096
const field=$('question')
field.maxLength=limit
let running
function update(){
  const n=new TextEncoder().encode(field.value).length
  $('size').textContent=n+' / '+limit+' bytes'
  $('send').disabled=!!running || !field.value.trim() || n>limit
}
function clear(){
  running?.controller.abort()
  running?.session?.destroy()
  running=null
  field.value=''
  field.disabled=false
  $('asked').textContent=$('reply').textContent=''
  $('answer').hidden=true
  $('state').textContent='Ready to encrypt'
  document.body.classList.remove('active')
  update()
}
$('clear').onclick=clear
window.addEventListener('pagehide',clear)
window.addEventListener('pageshow',e=>{if(e.persisted) clear()})
field.oninput=update
field.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault()
    if(!$('send').disabled) $('composer').requestSubmit()
  }
}
async function post(path,body,signal){
  const res=await fetch((shared&&model!=='qwen'?'/'+model:'')+'/api/'+path,{method:'POST',body:JSON.stringify(body),signal,
    headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',cache:'no-store',mode:'same-origin'})
  if (!res.ok) throw res.status
  return res.json()
}
$('composer').onsubmit=async e=>{
  e.preventDefault()
  if(running || $('send').disabled)return
  const question=field.value.trim()
  clear()
  const job={controller:new AbortController()}
  running=job
  const timer=setTimeout(()=>job.controller.abort(),135000)
  field.disabled=true
  update()
  document.body.classList.add('active')
  $('answer').hidden=false
  $('asked').textContent=question
  $('state').textContent='Getting a one-use key…'
  try{
    const ticket=await post('sealed-key',{},job.controller.signal)
    if(running!==job)return
    job.session=seal(model,ticket,question)
    $('state').textContent='Encrypted · Waiting for '+name+'…'
    const reply=await post('sealed',job.session.body,job.controller.signal)
    if(running!==job)return
    $('reply').textContent=job.session.open(reply)
    $('state').textContent='Decrypted in this browser'
  }catch(err){
    if(running!==job)return
    $('state').textContent=err===429?'Server busy. Try again shortly.':err===400?'Check the message or try a shorter question.':'Encrypted exchange failed. No automatic retry.'
  }finally{
    clearTimeout(timer)
    job.session?.destroy()
    if(running===job){
      running=null
      field.disabled=false
      update()
    }
  }
}
clear()

// Braided rings close around the keyhole as the server works.
const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d')
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let last=-100
function draw(ms){
  if(!reduce.matches)requestAnimationFrame(draw)
  if(ms-last<33&&!reduce.matches)return
  last=ms
  ctx.clearRect(0,0,840,340)
  ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--glow')
  const t=ms*.00045
  for(let j=0;j<13;j++)for(let i=0;i<128;i++){
    const a=i*Math.PI/64, b=j*Math.PI/6+2*a+t
    const r=running?146:190
    const x=420+(r+50*Math.cos(b))*Math.cos(a)
    const y=176+78*Math.sin(a)+40*Math.sin(b)+24*Math.cos(3*a-t)
    const z=(1+Math.cos(b+t))/2
    ctx.globalAlpha=.12+.8*z
    ctx.beginPath();ctx.arc(x,y,.95+1.65*z,0,Math.PI*2);ctx.fill()
  }
  ctx.globalAlpha=1
  for(let y=-31;y<=32;y+=5)for(let x=-20;x<=20;x+=5){
    if(x*x+(y+13)**2<275 || (y>=0&&Math.abs(x)<6+y*.18))ctx.fillRect(418+x,168+y,4,4)
  }
}
reduce.onchange=()=>{if(!reduce.matches)requestAnimationFrame(draw)}
draw(0)
