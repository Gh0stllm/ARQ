const $=id=>document.getElementById(id)
const tuned='b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'
const changes=["85e5c49f9668d3ad7cba7a5037df110d5c33bc14aef507a2287864ede6ec3cbe", "79ad5e7bb988552d4d87ccdbab647312f2b8fc4573595ef835fe6ad6be11efd4", "4910ed71575dc4c8af42f4ec4c4713fac4f4640f44f028cae82482328e330fd5", "d1a4124b50532ace80a9f4ab663b4fc5c2c90e436983fa1062d3a19881032ef7", "d0cccd33c73b8cb27aeb0f38edcd7840c268720a445ab58755c7c1cc163030d5", "33ac8847db0a5458df37d02fcaf8aff3f16d7857fd719979b25062af5f4856b9", "4dd923f86978ba1bc81bd106949118053b7ec4151b746a66cd9e7020a72ff513", "bf251aa31ad80942d4a3e80eda0004895ff38da30f1d2e0740c6b7a876a71fa1", "1d97135eb14b1056a63a6e96f07497064fa8a3c3ecd98b9c4aa0f593426d37c6", "ed891d0b57e5bada4c0ff72a233c5a2b79ce7220da2ed87989614c16a490e015", "266e1eb279951092e87f9f49ed0d19b72b98494e2357db05357d32fec1677f46"]
const original='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
const valid=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
function make(tag,text,cls){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(cls)n.className=cls
  return n
}
function block(h){
  const a=make('a','#'+h+' ↗')
  a.href='/#block/'+h
  return a
}
let model=''
async function archive(pin){
  if(model && model!==pin)throw Error()
  if(model)return
  const heights=Array.from({length:34},(_,i)=>62128+i)
  if(pin===tuned){
    for(let i=22;i<=32;i+=3){
      await Promise.all(heights.slice(i,Math.min(33,i+3)).map(async (_,j)=>{
        const k=i+j
        const s=await read('v2-part-'+k)
        if(s?.kind!=='archive'||s.model!==tuned||s.revision!==2||s.part!==k||
           s.sha3!==changes[k-22]||s.height<63044)throw Error()
        heights[k]=s.height
      }))
    }
    for(let i=23;i<=32;i++)if(heights[i]<=heights[i-1])throw Error()
  }
  model=pin
  $('version').textContent=pin===tuned?'Qwen3 · ARQ fine-tune':'Qwen3 · Original'
  $('digest').textContent=pin
  $('parts').replaceChildren(...heights.map((h,i)=>{
    const a=block(h)
    a.title='Part '+(i+1)+' of 34 · '+(h>62161?'Fine-tuned':'Original')
    return a
  }))
}
const parts=Array.from({length:6},()=>{
  const bar=make('div')
  for(let i=0;i<20;i++)bar.append(make('i'))
  $('strip').append(bar)
  return bar
})
async function read(key){
  const r=await fetch('/v1/inference/'+key,{cache:'no-store',signal:AbortSignal.timeout(9000)})
  if(r.status===404)return null
  if(!r.ok)throw Error()
  const step=await r.json()
  if(![original,tuned].includes(step.model)||!valid(step.root)||!valid(step.body_id)||!Number.isSafeInteger(step.height))throw Error()
  return step
}
function add(step){
  const article=make('article'),line=make('div',null,'line')
  line.append(block(step.height),make('span','Output '+(step.cursor+1)+'–'+(step.cursor+step.count)))
  const details=make('details')
  details.append(make('summary','Token IDs and state root'))
  if(step.prompt)details.append(make('code','Prompt · '+step.prompt.join(' ')))
  details.append(make('code','Output · '+step.tokens.join(' ')),make('code','Root · '+step.root))
  article.append(line,details)
  $('steps').append(article)
  parts[step.cursor/20].className='ok'
}
let id='',cursor=0,lastHeight=0,limit=120
async function refresh(){
  try{
    const hash=location.hash.slice(1)
    if(hash&&hash!=='model'&&!valid(hash)){
      $('status').textContent='Invalid request ID'
      return
    }
    const next=valid(hash)?hash:(await read('latest'))?.request
    if(!valid(next))throw Error()
    if(next!==id){
      model=""
      $("digest").textContent=""
      $("version").textContent="34 signed parts"
      $("parts").replaceChildren()
      id=next
      cursor=lastHeight=0
      $('steps').replaceChildren()
      limit=120
      parts.forEach(p=>{p.className='';p.hidden=false})
      $('request').textContent='Request · '+id
      $('request').href='#'+id
    }
    while(cursor<limit){
      parts[cursor/20].className='waiting'
      const s=await read(id+'-'+cursor)
      if(!s)break
      const tokens=t=>Array.isArray(t)&&t.every(n=>Number.isInteger(n)&&n>=0&&n<151936)
      if(s.request!==id||s.cursor!==cursor||s.height<=lastHeight||s.count!==20||
          !tokens(s.tokens)||s.tokens.length!==20||
          (cursor===0?s.kind!=='open'||![20,40,60,80,100,120].includes(s.limit)||!tokens(s.prompt):s.kind!=='continue'))throw Error()
      await archive(s.model)
      if(!cursor){
        limit=s.limit
        parts.forEach((p,i)=>{p.hidden=i*20>=limit})
      }
      add(s)
      cursor+=s.count
      lastHeight=s.height
      $('status').textContent=cursor+' / '+limit+' tokens recorded'
    }
    $('status').textContent=!cursor?'No opening block found yet':cursor+' / '+limit+' tokens recorded · '+(cursor===limit?'Complete':'Waiting for the next step')
    if(valid(hash)&&cursor===limit)return
  }catch{
    $('status').textContent='Unable to confirm the next record. Retrying…'
  }
  setTimeout(refresh,cursor===limit?10000:4500)
}
window.addEventListener('hashchange',()=>location.reload())
refresh()
