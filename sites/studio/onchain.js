import {sculpture} from './field.js'
const $=id=>document.getElementById(id),model=document.documentElement.dataset.model
const gemma=model==='gemma',storage='arq-'+model+'-public-run'
const chain=gemma?'58c388804c10630e04e395fe702d804ae97e7b2f7c23a217b7794b1e0f1108bc':'04ba7ecb38e73eae30c56dc29d5cba1656c291616580a2305968931956143b3e'
const sha=gemma?'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19':'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a'
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
let ready=false,job='',record=null,polls=0
sculpture($('field'),gemma)
function warn(msg){$('problem').hidden=!msg;$('problem').textContent=msg}
function allow(){
 const query=$('prompt').value.trim(),size=new TextEncoder().encode(query).length
 $('send').disabled=!!job||!ready||!$('consent').checked||!size||size>512
 $('length').textContent=size>512?'Over 512 bytes':'80 input tokens including formatting'
}
function tiles(blocks=[],running=false){
 for(let i=0;i<6;i++){
  const item=blocks[i],old=$('tiles').children[i]
  if(item&&old?.tagName==='A')continue
  const b=document.createElement(item?'a':'div')
  b.textContent=item?'#'+item.height:'0'+(i+1)
  if(item){
   const label=document.createElement('small')
   label.textContent='4 votes ↓';b.append(label)
   b.href='./public/certificate/'+item.height;b.download='block-'+item.height+'.bin'
   b.title='20 tokens · '+item.seconds+' s · Download signed block'
  }else if(running&&i===blocks.length)b.className='waiting'
  if(old)old.replaceWith(b);else $('tiles').append(b)
 }
 $('progress').textContent=blocks.length*20+' / 120 tokens'
}
async function health(){
 if(job||document.hidden)return
 try{
  const res=await fetch('./public/status',{signal:AbortSignal.timeout(6000)})
  const s=await res.json()
  if(!res.ok||s.chain!==chain||s.sha!==sha||s.model!==model||!s.available)throw Error()
  if(job)return
  ready=!s.busy;$('state').textContent=ready?'Four staging validators':'Busy · checking again shortly'
 }catch{if(!job){ready=false;$('state').textContent='Staging offline'}}
 allow()
}
function remember(id){job=id;try{if(id)sessionStorage.setItem(storage,id);else sessionStorage.removeItem(storage)}catch{}}
function reset(){
 remember('');record=null;ready=false;polls=0;warn('')
 $('tiles').replaceChildren();tiles()
 $('answer').textContent=$('question').textContent=''
 $('consent').checked=false;$('form').hidden=false;$('details').hidden=true
 allow();health()
}
function draw(row){
 if(row.id!==job||row.model!==model||row.chain!==chain||row.sha!==sha||!Array.isArray(row.blocks)||row.blocks.length>6)throw Error()
 if(row.state==='too_long'){reset();warn('Use a shorter question. The model allows 80 input tokens including formatting.');return true}
 const blocks=row.blocks
 if(blocks.some((b,i)=>!Number.isSafeInteger(b.height)||b.height!==blocks[0].height+i||!hex(b.root)||!hex(b.tx)||!hex(b.certificate)||b.votes!==4||b.tokens?.length!==20))throw Error()
 const done=row.state==='done',failed=['failed','interrupted','halted'].includes(row.state)
 if(done&&blocks.length!==6)throw Error()
 record=row;warn('')
 $('state').textContent=done?'Confirmed · Staging':failed?'Run interrupted':blocks.length===6?'Checking results':'Confirming block '+(blocks.length+1)+' / 6'
 $('question').textContent=row.prompt||''
 $('answer').textContent=(row.answer||'').trimEnd()
 $('details').hidden=!blocks.length&&!failed
 $('request').textContent=row.request||'—';$('chain').textContent=chain
 $('root').textContent=blocks.at(-1)?.root||'—'
 $('another').hidden=!done&&!failed;$('save').hidden=!blocks.length
 tiles(blocks,!done&&!failed)
 if(failed)warn('The staging run stopped. Confirmed steps stay recorded.')
 return done||failed
}
async function poll(){
 const id=job
 if(!id)return
 try{
  const r=await fetch('./public/run/'+id,{signal:AbortSignal.timeout(6500)})
  if(job!==id)return
  if(r.status===404&&++polls>=6){reset();warn('The server did not find that request. No automatic retry was sent.');return}
  if(!r.ok)throw Error()
  const result=await r.json()
  if(job!==id||draw(result))return
 }catch{if(job===id)warn('Reconnecting to this request. No new question will be submitted.')}
 if(job===id)setTimeout(poll,1600)
}
$('prompt').oninput=$('consent').onchange=allow
$('form').onsubmit=async e=>{
 e.preventDefault()
 allow()
 if($('send').disabled)return
 const prompt=$('prompt').value.trim()
 remember(crypto.randomUUID().replaceAll('-',''))
 $('form').hidden=true;warn('');$('state').textContent='Submitting to staging';tiles([],true)
 try{
  const res=await fetch('./public/submit',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({id:job,consent:'publish-staging-v1',chain,prompt}),signal:AbortSignal.timeout(9000)})
  if([400,403,409,413,415,429].includes(res.status)){
   reset();warn(res.status===429?'Staging is busy or the daily test allowance is used up. Try later.':'Question rejected. Check the text and length.');return
  }
  if(!res.ok)throw Error()
  $('prompt').value=''
 }catch{warn('Submission status unknown. Checking the same request.')}
 poll()
}
$('save').onclick=()=>{
 if(!record)return
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}))
 a.download=model+'-staging-'+job+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('another').onclick=()=>{reset();$('prompt').focus()}
$('consent').checked=false
try{job=sessionStorage.getItem(storage)||''}catch{}
if(/^[a-f0-9]{32}$/.test(job)){$('form').hidden=true;tiles([],true);poll()}else reset()
setInterval(health,12000)
document.addEventListener('visibilitychange',health)
