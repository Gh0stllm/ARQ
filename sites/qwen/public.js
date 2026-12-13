const el=id=>document.getElementById(id)
const form=document.querySelector('form'),button=form.querySelector('button')
const question=el('prompt'), consent=el('ok'), store='arq.public.pending.v1'
const explorer='https://explorer.arq.fyi/qwen/runs.html'
let busy=false, retries=0
const slots=Array.from({length:6},()=>el('slots').appendChild(document.createElement('div')))
const update=()=>{
  button.disabled=busy||!question.value.trim()||!consent.checked
  question.disabled=consent.disabled=busy
}
function progress(n) {
  slots.forEach((slot,i)=>slot.className=i<n?'done':busy&&i===n?'next':'')
  el('count').textContent=(n*20)+' / 120'
}
function finish(status,n) {
  busy=false
  consent.checked=false
  el('state').textContent=status
  sessionStorage.removeItem(store)
  progress(n)
  update()
}
async function check(id,prompt) {
  const publishing=prompt!==undefined
  try {
    const response=await fetch(publishing?'/api/public':'/api/public-status',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(publishing?{id,prompt,consent:'publish-this-prompt-and-output-v1'}:{id})
    })
    if(publishing&&[400,403,422,429].includes(response.status)){
      const reason={400:'Use a plain-text question.',403:'Reload the page to review publication again.',
        422:'Please shorten the question. The question and chat formatting can use up to 80 tokens.',
        429:'Busy. Try again later.'}
      return finish(reason[response.status],0)
    }
    const data=await response.json()
    if(!response.ok||data.id!==id||!/^[0-9a-f]{64}$/.test(data.request)||!Array.isArray(data.heights)){
      if(!publishing&&response.status===404&&retries>=4)
        return finish('No request found. Check the explorer before trying again.',0)
      throw Error()
    }
    retries=0
    const ref=data.reference
    if(publishing && typeof ref?.note==='string' && /^https:\/\//.test(ref.url)) {
      el('source').href=ref.url
      el('fact').textContent=ref.note
      el('reference').hidden=false
    }
    const n=data.heights.length
    el('run').href=explorer+'#'+data.request
    el('run').textContent='Inspect this run ↗'
    el('answer').textContent=data.text||''
    progress(n)
    el('state').textContent=n?'Confirmed through #'+data.heights.at(-1):'Waiting for the first block'
    if(data.state==='complete'&&n===6) {
      question.value=''
      return finish('Complete · '+(data.fee/1e9).toFixed(9)+' ARQ sponsored',n)
    }
  } catch {
    retries++
    el('state').textContent='Checking submission. No automatic resubmission.'
  }
  setTimeout(()=>check(id),retries?4500:2000)
}
question.oninput=()=>{consent.checked=false;update()}
consent.onchange=update
form.onsubmit=event=>{
  event.preventDefault()
  if(busy||!consent.checked||!question.value.trim())return
  const id=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
  try{sessionStorage.setItem(store,id)}catch{el('state').textContent='Allow session storage to track this run.';return}
  busy=true
  retries=0
  el('state').textContent='Submitting once…'
  el('reference').hidden=true
  el('answer').textContent=''
  el('run').href=explorer
  el('run').textContent='Explore public runs ↗'
  progress(0)
  update()
  check(id,question.value)
}
consent.checked=false
let pending
try{pending=sessionStorage.getItem(store)}catch{}
if(/^[0-9a-f]{64}$/.test(pending)){
  busy=true
  el('state').textContent='Checking your previous submission…'
  check(pending)
}
progress(0)
update()
