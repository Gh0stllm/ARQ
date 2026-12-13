import {studio,$,post,hash,delay} from './studio.js'
import {tokenizer} from './tokenizer.js'

const storage='arq-stage-pending'
const pinned='405e019897ec72c5c9b02c4934ae2ed25ae70d7b0680fca5ea2fa788cd661293'
const loopback=['localhost','127.0.0.1'].includes(location.hostname)
let codec,chain,chunk,pending=true
const fee=(prompt,count)=>100000+80000*(prompt.length-1)+110000*count
const idsValid=a=>Array.isArray(a)&&a.every(v=>Number.isInteger(v)&&v>=0&&v<50257)
const ui=studio({
  name:'GPT-2',
  about:[
    'Give GPT-2 a few opening words and it will continue them. For questions and answers, open Qwen from the sidebar.',
    'This separate staging chain uses test ARQ. Your text and its continuation are recorded there. Keep secrets and personal details out.',
    'The browser converts words to token IDs. Validators run the model and the browser displays each confirmed chunk. Expand the activity panel for state roots and timings.'
  ],
  validate:text=>{
    const prompt=codec?.encode(text)||[],count=Number($('limit').value)
    const valid=!!text.trim()&&prompt.length>0&&prompt.length<=12&&idsValid(prompt)
    $('count').textContent=valid?prompt.length+'/12 · '+(fee(prompt,count)/1e9).toFixed(6)+' test ARQ sponsored':
      prompt.length>12?prompt.length+'/12 · Shorten your opening':'1–12 input tokens'
    return valid
  },
  submit:text=>{
    const req={chain,prompt:codec.encode(text),count:Number($('limit').value),request:crypto.randomUUID().replaceAll('-','')}
    try{sessionStorage.setItem(storage,JSON.stringify(req))}catch{return ui.notice('Enable session storage to track this run.')}
    run(req,false)
  }
})

async function* stream(body){
  const reader=body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer=''
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      buffer+=value
      if(buffer.length>131072)throw Error()
      const lines=buffer.split('\n')
      buffer=lines.pop()
      for(const line of lines)if(line.trim())yield JSON.parse(line)
    }
    if(buffer.trim())yield JSON.parse(buffer)
  }finally{await reader.cancel().catch(()=>{})}
}
async function run({prompt,count,request},resume){
  const r=ui.begin(codec.decode(prompt),count),output=[]
  function end(message,done=false){
    try{sessionStorage.removeItem(storage)}catch{}
    ui.finish(message,done)
  }
  for(let attempt=0;attempt<3;attempt++){
    const restoring=resume||attempt>0
    if(restoring){r.phase='Restoring staging run';ui.render()}
    try{
      const response=restoring?await post('/resume',{request},145000):await post('/run',{prompt,count,request},145000)
      if(!response.ok){
        const errors={400:'Check the prompt length.',403:'Reopen the staging page.',409:'Already running.',429:'Queue full. Try later.'}
        if(!restoring&&errors[response.status])return end(errors[response.status])
        if(restoring&&response.status===404&&attempt===2)return end('Run unavailable. Check before submitting again.')
        throw Error()
      }
      for await(const d of stream(response.body)){
        if(d.event==='queue'){
          r.phase=d.ahead?d.ahead+' ahead in queue':'Waiting for a staging block'
        }else if(d.event==='declined')return end('Sponsor declined this request.')
        else if(d.event==='lost')return end(d.submitted?'Disconnected. Result unknown.':'Disconnected before submission.')
        else if(d.event==='complete'){
          if(!r.id||d.job!==r.id||output.length!==count)throw Error()
          return end('Complete · staging #'+r.blocks.at(-1).height+' · '+(fee(prompt,count)/1e9).toFixed(6)+' test ARQ',true)
        }else{
          if(d.event!=='slot'||d.dual_votes!==4||!hash(d.job)||!hash(d.root)||(r.id&&r.id!==d.job)||
            !Number.isSafeInteger(d.height)||d.height<1||!Number.isFinite(d.elapsed_s)||d.elapsed_s<0||
            !Number.isInteger(d.offset)||d.offset<0||d.offset>=count||d.offset%chunk||
            !idsValid(d.ids)||d.ids.length!==Math.min(chunk,count-d.offset)||
            d.fee!==(d.offset===0?fee(prompt,count):0))throw Error()
          if(d.offset<output.length){
            const prev=r.blocks[d.offset/chunk]
            if(prev?.height===d.height&&prev.root===d.root&&d.ids.every((v,i)=>output[d.offset+i]===v))continue
            throw Error()
          }
          if(d.offset!==output.length||d.height<=(r.blocks.at(-1)?.height||0))throw Error()
          r.id=d.job
          output.push(...d.ids)
          r.n=output.length
          r.text=codec.decode(output)
          r.blocks.push({height:d.height,size:d.ids.length,seconds:d.elapsed_s,root:d.root})
          r.phase='Staging #'+d.height+' · 4 / 4 dual votes'
        }
        ui.render()
      }
    }catch{/* Resume only by the existing request ID. */}
    await delay(1200)
  }
  ui.finish('Incomplete receipt. Reload to check the same request.')
  pending=true
  ui.network(null)
  ui.notice('Reload to recover the existing request before starting another.')
  blocked=true
}
let blocked=false
async function refresh(){
  try{
    const res=await fetch('/profile',{cache:'no-store',signal:AbortSignal.timeout(6000)})
    const p=await res.json()
    if(!res.ok||!hash(p.chain)||(!loopback&&(p.chain!==pinned||p.chunk!==100||p.decoder!=='H2'))||
       (chain&&p.chain!==chain)||![20,100].includes(p.chunk))throw Error()
    if(!codec){
      const dict=await fetch('/tokenizer.json',{signal:AbortSignal.timeout(15000)})
      if(!dict.ok)throw Error()
      codec=tokenizer(await dict.json())
      chain=p.chain
      chunk=p.chunk
      if(chunk<100)for(const opt of [...$('limit').options])if(+opt.value>100)opt.remove()
    }
    if(blocked)return
    ui.network(p)
    if(pending){
      pending=false
      let req
      try{req=JSON.parse(sessionStorage.getItem(storage))}catch{}
      if(req?.chain===chain&&/^[0-9a-f]{32}$/.test(req.request)&&idsValid(req.prompt)&&req.prompt.length>=1&&
         req.prompt.length<=12&&Number.isInteger(req.count)&&req.count>0&&req.count<=(chunk===100?200:100)){
        $('limit').value=String(req.count)
        run(req,true)
      }
    }
  }catch{if(!blocked)ui.network(null)}
  if(!blocked)setTimeout(refresh,15000)
}
refresh()
