import {roster} from './roster.mjs'
import {sculpture,model} from './sculpture.js'
// Tabs opened before this release still contain the old countdown template.
if(!document.getElementById('models')){
 try{
  const response=await fetch('/',{cache:'no-store',signal:AbortSignal.timeout(3800)})
  const doc=new DOMParser().parseFromString(await response.text(),'text/html')
  const home=doc.querySelector('#home-content')?.content
  if(response.ok&&home?.querySelector('#models')){
   document.head.append(...doc.querySelectorAll('link[href="/projects.css"],link[href="/network/add.css"]'))
   document.body.replaceChildren(home)
  }
 }catch{} // Preserve the embedded page if a visitor has lost connectivity.
}
let latestBlock,updateTiles
import('./network/add.js').catch(()=>{}) // Plain links still open manual setup.
import('./projects.js').then(m=>{
 updateTiles=m.onBlock
 if(latestBlock)updateTiles(latestBlock,document.body.classList.contains('online'))
}).catch(()=>{})
const $=id=>document.getElementById(id)
const all=s=>Array.from(document.querySelectorAll(s))
const pref=matchMedia('(prefers-reduced-motion: reduce)')
let stopped=pref.matches,seconds=1.83,prev=0,frame,hero,inView=true,lab=false,step=0
const proof=model($('proof'))
function paint(now){
 frame=0
 if(document.hidden)return
 if(!stopped&&(inView||lab))frame=requestAnimationFrame(paint)
 if(now&&prev&&now-prev<1000/32)return
 if(now&&prev)seconds+=Math.min((now-prev)*.001,.1)
 if(now)prev=now
 if(inView)hero?.render(seconds,stopped)
 if(lab)proof.render(seconds)
}
function update(){
 cancelAnimationFrame(frame);paint(0)
}
function motion(value){
 stopped=value;prev=0
 document.documentElement.classList.toggle('still',stopped)
 $('motion').title=stopped?'Play motion':'Pause motion'
 $('motion').setAttribute('aria-label',$('motion').title)
 $('motion').querySelector('use').setAttribute('href',stopped?'#play':'#pause')
 update()
}
$('motion').onclick=()=>motion(!stopped)
pref.addEventListener('change',()=>motion(pref.matches))
motion(stopped)
const watch=new IntersectionObserver(entries=>{
 for(const {target,isIntersecting} of entries){
  if(target.id==='universe')inView=isIntersecting
  else if(target.id==='proof')lab=isIntersecting
  else if(isIntersecting){target.classList.remove('waiting');watch.unobserve(target)}
 }
 update()
})
for(const el of all('.reveal')){
 if(el.getBoundingClientRect().top>innerHeight&&!stopped)el.classList.add('waiting')
 watch.observe(el)
}
watch.observe($('universe'));watch.observe($('proof'))
let resizeTimer
const size=new ResizeObserver(()=>{
 clearTimeout(resizeTimer)
 resizeTimer=setTimeout(()=>{hero?.resize();proof.resize();update()},65)
})
size.observe($('universe'));size.observe($('proof'))
sculpture($('space'),$('drag')).then(m=>{
 hero=m;update()
 for(const id of ['next','prev'])$(id).onclick=()=>{hero.shift(id==='next'?1:-1);update()}
 for(const type of ['pointermove','keydown','pointerdown'])$('drag').addEventListener(type,()=>{if(stopped)update()})
}).catch(()=>{
 $('universe').classList.add('fallback');document.querySelector('.carousel').hidden=true;$('drag').hidden=true
})
function menu(open){
 $('nav').classList.toggle('open',open);$('menu').setAttribute('aria-expanded',String(open))
}
$('menu').onclick=()=>menu(!$('nav').classList.contains('open'))
document.addEventListener('click',e=>{if(!e.target.closest('#menu'))menu(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('nav').classList.contains('open')){menu(false);$('menu').focus()}})
const anchors=all('nav a[href^="#"]')
function onScroll(){
 $('scrollbar').style.transform='scaleX('+Math.min(1,scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight))+')'
 const active=anchors.filter(a=>document.getElementById(a.hash.slice(1)).getBoundingClientRect().top<innerHeight*.43).pop()
 for(const a of anchors)a.classList.toggle('active',a===active)
}
window.addEventListener('scroll',onScroll,{passive:true});onScroll()
if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView({behavior:"instant"})
const tabs=all('#chapters button')
const switches=document.querySelector('.switches')
function select(n){
 step=n
 tabs.forEach((b,i)=>{
  b.setAttribute('aria-expanded',String(i===n));$('ex'+i).hidden=i!==n
 })
 $('modelCaption').textContent=['ML-DSA-87','SLH-DSA-SHAKE-256s','Quorum model'][n]
 $('modelHint').textContent=['Drag to rotate','Trace a hash path',proof.seats.filter(Boolean).length+' of 12 votes'][n]
 switches.hidden=n!==2
 proof.select(n);update()
}
for(let i=0;i<12;i++){
 const b=document.createElement('button')
 b.textContent='V'+i;b.setAttribute('aria-label','Simulated validator '+i);b.setAttribute('aria-pressed','true')
 b.onclick=()=>{proof.seats[i]=!proof.seats[i];b.setAttribute('aria-pressed',String(proof.seats[i]));select(2)}
 switches.append(b)
}
tabs.forEach((b,i)=>b.onclick=()=>{select(i);if(innerWidth<=760)$('protocol').querySelector('.model').scrollIntoView({block:'nearest'})})
all('[data-step]').forEach(a=>a.addEventListener('click',()=>select(Number(a.dataset.step))))
$('proof').addEventListener('pointermove',()=>{if(stopped)update()})
const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
let tip=0,fetching=false,stamp=0
function age(t){
 const seconds=Math.max(0,Math.floor(Date.now()/1000-t))
 return seconds<60?seconds+'s':seconds<3600?Math.floor(seconds/60)+'m':Math.floor(seconds/3600)+'h'
}
function health(live){
 updateTiles?.(latestBlock,live)
 document.body.classList.toggle('online',live)
 $('health').textContent=live?'Mainnet live':'Feed delayed'
 $('retry').hidden=live
 $('feedStatus').textContent=live?'ARQ mainnet · updates every five seconds':tip?'Showing last received blocks':'Live data unavailable'
 $('empty').hidden=!!tip
 if(!tip)$('empty').textContent='Try again or open the explorer.'
}
function row(block){
 const a=document.createElement('a')
 a.className='grid';a.href='https://explorer.arq.fyi/#block/'+block.height;a.dataset.time=block.proposed_at_unix
 a.innerHTML='<strong></strong><small></small><span></span><span></span><small></small><svg><use href="#ne"/></svg>'
 const fields=['#'+block.height.toLocaleString('en-US'),block.root.slice(0,7)+'…'+block.root.slice(-6),block.transaction_count,roster(block).seats.length+' / '+roster(block).count,age(block.proposed_at_unix)]
 fields.forEach((v,i)=>a.children[i].textContent=v)
 return a
}
async function load(){
 if(fetching||document.hidden)return
 fetching=true
 try{
  const result=await fetch('/v1/blocks?limit=5',{cache:'no-store',signal:AbortSignal.timeout(9500)})
  if(!result.ok)throw Error()
  const {blocks}=await result.json()
  if(!blocks?.length||!blocks.every((b,i)=>b.chain===chain&&b.profile==='ARQ_CAT5_BLOCK_V1'&&Number.isSafeInteger(b.height)&&
    b.height===blocks[0].height-i&&/^[0-9a-f]{64}$/.test(b.root)&&roster(b)&&Number.isFinite(b.proposed_at_unix)))throw Error()
  const latest=blocks[0]
  if(latest.height<tip)throw Error()
  latestBlock=latest
  stamp=latest.proposed_at_unix
  if(latest.height>tip){
   if(tip&&!stopped){hero?.hit();$('tip').animate([{opacity:.2,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:470})}
   const rows=blocks.map(row)
   if(tip)rows[0].classList.add('new')
   tip=latest.height
   $('tip').textContent='#'+tip.toLocaleString('en-US')
   // Hold the table still while a visitor is inspecting a particular row.
   if(!$('rows').matches(':hover,:focus-within'))$('rows').replaceChildren(...rows)
   else $('rows').onpointerleave=$('rows').onfocusout=()=>{
    requestAnimationFrame(()=>{if(!$('rows').matches(':hover,:focus-within')&&latest.height===tip)$('rows').replaceChildren(...rows)})
   }
  }
  health(Math.abs(Date.now()/1000-stamp)<45)
 }catch{health(false)}finally{fetching=false}
}
function refresh(){
 all('[data-time]').forEach(a=>a.children[4].textContent=age(+a.dataset.time))
 if(stamp&&Math.abs(Date.now()/1000-stamp)>=45)health(false)
}
$('retry').onclick=load
document.addEventListener('visibilitychange',()=>{prev=0;update();if(!document.hidden)load()})
load();setInterval(load,5000);setInterval(refresh,1000)
