const $=id=>document.getElementById(id)
const model='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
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
$('digest').textContent=model
for(let h=62128;h<=62161;h++)$('parts').append(block(h))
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
  if(step.model!==model||!valid(step.root)||!valid(step.body_id)||!Number.isSafeInteger(step.height))throw Error()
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
let id='',cursor=0,lastHeight=0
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
      id=next
      cursor=lastHeight=0
      $('steps').replaceChildren()
      parts.forEach(p=>p.className='')
      $('request').textContent='Request · '+id
      $('request').href='#'+id
    }
    while(cursor<120){
      parts[cursor/20].className='waiting'
      const s=await read(id+'-'+cursor)
      if(!s)break
      const tokens=t=>Array.isArray(t)&&t.every(n=>Number.isInteger(n)&&n>=0&&n<151936)
      if(s.request!==id||s.cursor!==cursor||s.height<=lastHeight||s.count!==20||
          !tokens(s.tokens)||s.tokens.length!==20||
          (cursor===0?s.kind!=='open'||s.limit!==120||!tokens(s.prompt):s.kind!=='continue'))throw Error()
      add(s)
      cursor+=s.count
      lastHeight=s.height
      $('status').textContent=cursor+' / 120 tokens recorded'
    }
    $('status').textContent=!cursor?'No opening block found yet':cursor+' / 120 tokens recorded · '+(cursor===120?'Complete':'Waiting for the next step')
    if(valid(hash)&&cursor===120)return
  }catch{
    $('status').textContent='Unable to confirm the next record. Retrying…'
  }
  setTimeout(refresh,cursor===120?10000:4500)
}
window.addEventListener('hashchange',()=>location.reload())
refresh()
