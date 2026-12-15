// Isolated UI test. Local static assets and deterministic hashes only.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {resolve}=require('node:path')
const hash=(alg,...parts)=>parts.reduce((h,p)=>h.update(p),createHash(alg)).digest()
const bytes=h=>Buffer.from(h,'hex')
const le=n=>{const p=Buffer.alloc(4);p.writeUInt32LE(n);return p}
const merkle=(tag,...parts)=>hash('sha3-256','ARQ_QWEN_ANCHOR_V1'+tag,...parts)
function block(height,models,phase,roster){
 const ai_activity=models.map(model=>{
  const value=hash('sha256',model+height)
  const id=hash('sha256','ARQ_ACTIVITY_V1\0'+model+'\0'+phase+'\0',value)
  return {model,phase,id:id.toString('hex'),value:value.toString('hex')}
 })
 const receipts=ai_activity.map(e=>e.id)
 let row=receipts.map((id,i)=>merkle('L',le(i),bytes(id)))
 while(row.length>1){
  const next=[]
  for(let i=0;i<row.length;i+=2)next.push(merkle('N',row[i],row[i+1]||row[i]))
  row=next
 }
 const root=merkle('R',le(receipts.length),row[0]).toString('hex')
 return {height,ai_activity,qwen:{count:receipts.length,receipts,root},
  chain:roster.network,roster:roster.standby,root:'f'.repeat(64),
  profile:'ARQ_CAT5_BLOCK_V1',quorum:8,validator_count:12,votes:8,seats:[0,1,2,3,4,5,6,7]}
}
;(async()=>{
 const b=await chromium.launch()
 try{
  const p=await b.newPage({viewport:{width:340,height:850}})
  const root=resolve(__dirname,'../../sites/explorer')
  p.setDefaultTimeout(6000)
  await p.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.hostname!=='mock.invalid')return r.abort()
   if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<link rel="stylesheet" href="/modes.css"><div class="model-picker"><div data-chat-list></div></div><div id="receipt-stream"></div><div id="receipt-status"></div><script type="module" src="/models/pulse.js"></script>'})
   return r.fulfill({path:root+u.pathname})
  })
  await p.goto('https://mock.invalid/')
  const keys=await p.locator('[data-chat]').evaluateAll(xs=>xs.map(x=>x.dataset.chat))
  assert.equal(keys.length,10)
  const roster=await p.evaluate(async()=>{const {network,standby}=await import('/network/roster.mjs');return {network,standby}})
  const push=async row=>{
   await p.evaluate(b=>window.dispatchEvent(new CustomEvent('arq-blocks',{detail:[b]})),row)
   await p.waitForFunction(h=>document.querySelector('#receipt-status').textContent.includes('#'+h),row.height)
  }
  const prompts=block(100000,keys,'prompt',roster)
  await push(prompts)
  assert.equal(await p.locator('[data-phase="Prompt"]').count(),10)
  await push(prompts)
  assert.equal(await p.locator('.receipt-line').count(),10)
  await push(block(100001,keys,'reply',roster))
  assert.equal(await p.locator('[data-phase="Reply"]').count(),10)
  const entries=()=>p.locator('.receipt-line').evaluateAll(xs=>xs.map(a=>a.href))
  const before=await entries()
  assert.equal(before.length,16)
  const bad=block(100002,keys,'reply',roster)
  bad.qwen.root='b'.repeat(64)
  await push(bad)
  const wrong=block(100003,keys,'prompt',roster)
  wrong.seats.pop()
  await push(wrong)
  assert.deepEqual(await entries(),before)
  console.log('All ten prompt and reply animations, repeated heights, invalid Merkle roots and insufficient votes passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
