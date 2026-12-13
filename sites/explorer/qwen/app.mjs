import { verifyAnswer, inclusion, verifyAnchor } from '../../../evm/qwen-receipt.mjs'

const $=id=>document.getElementById(id)
const steps=[...$('steps').children]
let action=0, receipt, confirmed=0
function state(title,sub,success,error=false){
  $('title').textContent=title
  $('sub').textContent=sub
  confirmed=success
  steps.forEach((li,i)=>li.dataset.state=i<success?'pass':i===success && error?'error':'')
  draw(0)
}
function field(name,text){
  const key=document.createElement('dt'), value=document.createElement('dd')
  key.textContent=name
  value.textContent=text
  $('facts').append(key,value)
  $('facts').hidden=false
}
async function check(file){
  const id=++action
  steps[0].textContent='AI signatures'
  if(location.hash)history.replaceState(null,'',location.pathname)
  receipt=null
  $('facts').replaceChildren()
  $('facts').hidden=$('lookup').hidden=true
  $('stage').textContent=file?'Local receipt':'Staging example'
  state('Checking signatures…','Checking the request and answer against the four pairs of AI signatures.',0)
  try {
    if(file && file.size>1048576) throw Error('Choose a Qwen JSON file smaller than 1 MiB.')
    const record=file?JSON.parse(await file.text()):EXAMPLE.record
    if(id!==action)return
    const answer=verifyAnswer(record)
    if(!file && inclusion(answer.root,EXAMPLE.proof)!==EXAMPLE.expected) throw Error('Sample path failed.')
    receipt=answer
    field('Receipt hash',answer.root)
    field('AI key roster',answer.roster)
    field('Answer tokens',answer.tokens)
    if(file){
      state('8 signatures valid','The request and answer match the signatures from all four included AI keys. Block inclusion is unconfirmed.',1)
      $('lookup').hidden=!LOOKUP_ENABLED
    }else{
      state('Receipt 1 of 28','All eight signatures passed. The path matches the recorded root in staging block 6. This example has no mainnet confirmation.',2)
      field('Staging batch root',EXAMPLE.expected.slice(18))
    }
  }catch(e){
    if(id===action)state('Receipt rejected',e instanceof SyntaxError?'Choose the signed JSON from Qwen.':'Check that you selected an intact Qwen receipt.',0,true)
  }
}
$('sample').onclick=()=>check(null)
$('file').onchange=e=>{
  const f=e.target.files[0]
  e.target.value=''
  if(f)check(f)
}
async function bytes(url,limit){
  const res=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(!res.ok || Number(res.headers.get('content-length'))>limit)throw Error('Unavailable')
  const data=new Uint8Array(await res.arrayBuffer())
  if(data.length>limit)throw Error('Oversized')
  return data
}
$('find').onclick=async()=>{
  if(!LOOKUP_ENABLED||!receipt)return
  const id=++action
  const received=receipt
  const base=received.roster?1:0
  $('lookup').hidden=true
  state('Checking mainnet…','Reading the receipt path and validator certificate.',base)
  try{
    const proof=JSON.parse(new TextDecoder().decode(await bytes('/v1/qwen/'+receipt.root,4096)))
    if(id!==action)return
    if(proof.receipt!==received.root||!Number.isSafeInteger(proof.height)||proof.height<61160)throw Error('Invalid height')
    const archive=await bytes('/v1/blocks/'+proof.height+'/finality/certificate.bin',240000)
    if(id!==action)return
    const result=verifyAnchor(receipt,proof,archive,Uint8Array.from(atob(PINNED_KEYS),c=>c.charCodeAt(0)))
    state('Included in block #'+result.height,result.votes+' validators signed this block. The receipt belongs to its batch of '+proof.count+'.',3)
    if(!base){steps[0].textContent='AI signatures · open the original receipt to check';steps[0].dataset.state=''}
    field('Batch root',result.commitment)
    field('Signed body',result.digest)
    const link=document.createElement('a')
    link.href='../#block/'+result.height
    link.textContent='View block #'+result.height+' ↗'
    $('facts').append(link)
  }catch{
    if(id===action){
      state('Inclusion unconfirmed','No matching signed block could be verified. Try again after the next payment block.',base)
      $('lookup').hidden=false
    }
  }
}

async function showReceipt(){
  if(!LOOKUP_ENABLED)return
  const root=/^#receipt\/([a-f0-9]{64})$/.exec(location.hash)?.[1]
  if(!root)return
  $('facts').replaceChildren()
  $('stage').textContent='ARQ MAINNET · QWEN'
  steps[0].textContent='AI signatures · original file required'
  receipt={root}
  field('Receipt hash',root)
  await $('find').onclick()
}
window.addEventListener('hashchange',showReceipt)
queueMicrotask(showReceipt)

// Four pairs of dotted strands converge on a receipt and its block.
const canvas=$('c'),ctx=canvas.getContext('2d')
function draw(t){
  const scale=Math.min(window.devicePixelRatio||1,2)
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale)
    canvas.height=Math.round(h*scale)
  }
  ctx.setTransform(scale,0,0,scale,0,0)
  ctx.clearRect(0,0,w,h)
  const dot=(x,y,r,color)=>{
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.arc(x,y,r,0,Math.PI*2)
    ctx.fill()
  }
  for(let y=7;y<h;y+=12)for(let x=7;x<w;x+=12)dot(x,y,.7,'#39362e')
  for(let seat=0;seat<4;seat++){
    const y=h*(.22+seat*.185)
    for(let k=-1;k<=1;k+=2)for(let j=0;j<39;j++){
      const u=j/38,a=(Math.sin(u*13-t*0.002+seat)+1)/2
      const yy=y+(h/2-y)*(1-Math.cos(u*Math.PI))/2+k*(1-u)*h*(.022+.025*a)
      dot(w*(.1+.57*u),yy,1+1.4*a,confirmed?'#f4b965':'#9c805a')
    }
  }
  for(let i=0;i<9;i++)for(let j=0;j<9;j++){
    const edge=i===0||i===8||j===0||j===8
    const bright=confirmed===3||confirmed===2&&edge
    const d=Math.min(w,h)*.026
    dot(w*.8+(i-4)*d,h/2+(j-4)*d,edge?1.9:1.4,bright?'#ffca80':edge?'#a08e72':'#433a30')
  }
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let last=0
function animate(now){
  if(!reduce.matches&&!document.hidden&&now-last>42){draw(now);last=now}
  if(!reduce.matches)requestAnimationFrame(animate)
}
reduce.addEventListener('change',()=>reduce.matches?draw(0):requestAnimationFrame(animate))
new ResizeObserver(()=>draw(0)).observe(canvas)
requestAnimationFrame(animate)
