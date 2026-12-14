import {showFees} from './fees.js';
import {studio,$,post,hash,delay} from './studio.js'

const key='arq.public.pending.v1'
const ui=studio({
  name:'Qwen',
  about:[
    'ARQ mainnet stores Qwen’s weights. In public mode, mainnet validators run the model and permanently record your question and answer as readable token IDs. Leave out passwords, keys and personal details.',
    'Each run starts with just this question. Your regular chat history stays separate. Mainnet validators process 20 tokens per block over six blocks. A sponsor pays up to 0.0197 ARQ.',
    'The model can give incorrect wallet and bridge instructions. Check the official documentation before signing. Reference notes are separate from the generated answer.'
  ],
  validate:text=>{
    const tooLong=new TextEncoder().encode(text).length>512
    $('count').textContent=tooLong?'Shorten to 512 bytes':'Sponsored · up to 0.0197 ARQ'
    return !!text.trim()&&!tooLong
  },
  submit:prompt=>{
    const id=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
    try{sessionStorage.setItem(key,id)}catch{return ui.notice('Enable session storage to track this run.')}
    run(id,prompt)
  }
})
async function run(id,prompt){
  const r=ui.begin(prompt??'Resumed public question',120)
  showFees(r.reply,prompt)
  function finish(message,done){
    try{sessionStorage.removeItem(key)}catch{}
    ui.finish(message,done)
  }
  let misses=0, initial=prompt!==undefined
  while(true){
    const publish=initial
    initial=false
    let retry=false
    try{
      const response=publish
        ?await post('/api/public',{id,prompt,consent:'publish-this-prompt-and-output-v1'})
        :await post('/api/public-status',{id})
      const errors={400:'Use plain text without special tags.',403:'Reload to review publication.',422:'Shorten the question to fit 80 tokens including formatting.',429:'The sponsor is busy. Try later.'}
      if(publish&&errors[response.status])return finish(errors[response.status])
      if(!publish&&!r.id&&response.status===404&&++misses>=4)return finish('Request missing. Check public runs before trying again.')
      const data=await response.json()
      const h=data.heights
      if(!response.ok||data.id!==id||!hash(data.request)||(r.id&&r.id!==data.request)||
        !['running','complete'].includes(data.state)||!Array.isArray(h)||h.length>6||
        !h.every((v,i)=>Number.isSafeInteger(v)&&v>(h[i-1]||0))||
        !r.blocks.every((b,i)=>h[i]===b.height)||
        !Number.isSafeInteger(data.fee)||data.fee<0||data.fee>19700000||
        (h.length&&typeof data.text!=='string'))throw Error()
      r.id=data.request
      r.text=data.text||''
      r.n=h.length*20
      r.blocks=h.map(height=>({height,size:20}))
      const ref=data.reference
      if(publish&&typeof ref?.note==='string'&&/^https:\/\/(?:[\w-]+\.)*(?:arq\.fyi|gh0st\.fyi|github\.com)\//.test(ref.url))r.reference=ref
      if(data.state==='complete'&&h.length===6)return finish('Complete · #'+h[5]+' · '+(data.fee/1e9).toFixed(9)+' ARQ sponsored',true)
      r.phase=h.length?'Confirmed through #'+h.at(-1):'Waiting for the first block'
    }catch{
      retry=true
      r.phase='Checking status. No automatic resubmission.'
    }
    ui.render()
    await delay(retry?4500:2000)
  }
}
async function refresh(){
  try{
    const res=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(6000)})
    ui.network(res.ok?await res.json():null)
  }catch{ui.network(null)}
  setTimeout(refresh,5000)
}
let pending
try{pending=sessionStorage.getItem(key)}catch{}
if(hash(pending))run(pending)
refresh()
