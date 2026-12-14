import {roster} from '../network/roster.mjs'
import {verify} from './verify.mjs'
const models={
 'opus-distill':['Opus 4.6 Distill','#ffa386','gemma.arq.fyi/opus-distill/'],
 'gpt-distill':['GPT-5.2 Distill','#7de6bd','phi.arq.fyi/gpt-distill/'],
 'kimi-distill':['Kimi 2.5 Distill','#b8adff','gemma.arq.fyi/kimi-distill/'],
 glm:['GLM-4.7 Flash','#a6d3ff','gemma.arq.fyi/glm/'],
 'glm-open':['Huihui GLM-4.7','#ff95b8','phi.arq.fyi/glm-open/'],
 gemma:['Gemma 3 4B','#c4adff','gemma.arq.fyi/',2375,'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19'],
 phi:['Phi-4 Mini','#a0efd0','phi.arq.fyi/',2377,'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a'],
 qwen:['Qwen3 1.7B','#ffe493','qwen.arq.fyi/'],
 huihui:['Huihui Qwen3','#ffa575','gemma.arq.fyi/huihui/'],
 dolphin:['Dolphin 7B','#8abfff','phi.arq.fyi/dolphin/']
}
const $=id=>document.getElementById(id)
const el=(t,s,c)=>{const a=document.createElement(t);a.textContent=s||'';if(c)a.className=c;return a}
const link=(text,href)=>{const a=el('a',text);a.href=href;return a}
const rpc=async path=>{
 const response=await fetch('/v1/'+path,{cache:'no-store',signal:AbortSignal.timeout(10000)})
 if(!response.ok)throw Error()
 return response.json()
}
const cards={},archives={},recent=new Map()
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let last=0
for(const [k,[name,tone,url,n]] of Object.entries(models)){
 const card=el('div','','card'),canvas=el('canvas'),status=el('small','Checking activity')
 canvas.width=400;canvas.height=200;canvas.setAttribute('aria-hidden','true')
 card.style.setProperty('--tone',tone)
 card.append(link(name+' ↗','https://'+url),canvas,status)
 $('models').append(card)
 cards[k]={status,ctx:canvas.getContext('2d'),tone,pulse:-10000}
 if(n){
  const pane=el('article','','card')
  pane.style.setProperty('--tone',tone);pane.append(el('b',name),el('small','Reading archive…'))
  $('archives').append(pane);archives[k]=pane
 }
}
function frame(t){
 if(!document.hidden&&t-last>40){
  last=t
  Object.values(cards).forEach(({ctx:c,tone,pulse},i)=>{
   c.clearRect(0,0,400,200);c.fillStyle=tone
   const power=reduce.matches?0:Math.max(0,1-(t-pulse)/3600)
   for(let x=0;x<39;x++)for(let j=-6;j<=6;j++){
    const u=x/38,s=Math.sin(u*Math.PI)
    const v=u*(9+i)+t*.002+i+j*.22
    const a=s*(Math.sin(v)*(.28+power*.52)+Math.cos(2*v-t*.003)*.16)
    const y=100+a*89+j*(5+s*4)
    c.globalAlpha=.14+.65*(1-Math.abs(j)/7)+power*.2
    c.beginPath();c.arc(10+x*10,y,1.6+power*1.65+Math.cos(v)*.52,0,2*Math.PI);c.fill()
   }
  })
 }
 if(!reduce.matches)requestAnimationFrame(frame)
}
frame(50)
async function archive(k){
 const [name,,,parts,hash]=models[k],pane=archives[k]
 try{
  const step=await rpc('inference/'+k+'-latest')
  if(step.model!==hash||step.parts!==parts||step.name!==k||!Number.isInteger(step.part)||step.part<0||step.part>=parts)throw Error()
  const block=await rpc('blocks/'+step.height)
  if(!roster(block)||block.body_id!==step.body_id||block.root!==step.root||block.model_archive?.part!==step.part)throw Error()
  const count=step.part+1,bar=el('progress')
  bar.max=parts;bar.value=count;bar.setAttribute('aria-label',name+' parts')
  const row=el('div','','line')
  row.append(el('b',name),link('#'+step.height+' ↗','/#block/'+step.height))
  const size=(Math.min(count*1048576,step.total_bytes)/1e6).toLocaleString(undefined,{maximumFractionDigits:1})
  pane.replaceChildren(row,bar,el('small',count+' / '+parts+' parts · '+size+' MB · '+(count===parts?'All parts recorded':'Uploading')),el('p','Pinned file SHA-256'),el('code',hash),link('Latest receipt ↗','/v1/inference/'+k+'-latest'))
 }catch{pane.replaceChildren(el('b',name),el('small','Archive status unavailable'))}
}
async function focus(){
 const id=location.hash.slice(1),target=$('focus')
 target.hidden=!/^[a-f0-9]{64}$/.test(id)
 if(target.hidden){delete target.dataset.id;return}
 if(target.dataset.id===id)return
 delete target.dataset.id
 target.textContent='Looking for a confirmed receipt…'
 try{
  const p=await rpc('qwen/'+id),b=await rpc('blocks/'+p.height)
  const e=b.ai_activity?.find(e=>e.id===id)
  if(!e||!Object.hasOwn(models,e.model)||p.receipt!==id||b.body_id!==p.body_id||!roster(b)||!await verify(e,b))throw Error()
  if(location.hash.slice(1)!==id)return
  target.dataset.id=id
  target.replaceChildren(el('b',models[e.model][0]+' · '+e.phase+' receipt'),el('code',id),
   el('p','The receipt matches the block’s Merkle root. '+b.seats.length+' validator signatures are listed in the certificate.'),
   link('Block #'+b.height+' ↗','/#block/'+b.height))
 }catch{if(location.hash.slice(1)===id)target.textContent='Receipt pending or unavailable. Checking again…'}
}
async function tick(){
 if(!document.hidden){
  try{
   const {blocks,height}=await rpc('blocks?limit=100')
   if(!blocks.length||blocks[0].height!==height||!roster(blocks[0]))throw Error()
   const events=[]
   for(const b of blocks){
    if(!roster(b))continue
    for(const e of b.ai_activity||[]){
     if(!Object.hasOwn(models,e.model))continue
     const key=b.body_id+e.id+b.qwen.root
     if(!recent.has(key))recent.set(key,await verify(e,b))
     if(recent.get(key))events.push({...e,height:b.height})
    }
   }
   if(recent.size>2048)recent.clear()
   for(const [k,state] of Object.entries(cards)){
    const group=events.filter(e=>e.model===k)
    if(group.length&&group[0].height>(state.height??height-1))state.pulse=performance.now()
    state.height=height
    state.status.textContent=group.length?group.length+' events · #'+group[0].height:'No recent receipts'
   }
   const feed=events.map(e=>{
    const [name,tone]=models[e.model],a=link('','#'+e.id)
    a.className='event';a.style.setProperty('--tone',tone)
    a.append(el('b',name),el('span',e.phase==='prompt'?'Prompt':'Reply'),el('code',e.id.slice(0,16)+'…'),el('small','#'+e.height+' ↗'))
    return a
   })
   $('feed').replaceChildren(...(feed.length?feed:[el('p','No activity receipts in this window.')]))
   $('head').textContent='Mainnet · #'+height+' · '+blocks[0].seats.length+' signatures'
   await Promise.all([archive('gemma'),archive('phi'),focus()])
  }catch{$('head').textContent='Mainnet unavailable · Retrying'}
 }
 setTimeout(tick,5000)
}
window.addEventListener('hashchange',()=>{focus();$('focus').scrollIntoView({block:'center'})})
tick()
