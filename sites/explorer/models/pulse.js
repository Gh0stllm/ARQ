// Consume the Explorer's existing ascending block window. Only the public
// event ID, phase, model and height are displayed. No request pairing.
import {models} from './directory.js'
import {verify} from './verify.mjs'
import {roster} from '../network/roster.mjs'
const feed=document.querySelector('#receipt-stream'),status=document.querySelector('#receipt-status')
const cards=[...document.querySelectorAll('[data-chat]')]
let head=0,queue=Promise.resolve()
const records=new Map()
function pulse(key,phase){
 for(const a of cards)if(a.dataset.chat===key)a.dispatchEvent(new CustomEvent('receipt',{detail:phase}))
}
function part(tag,text){
 const n=document.createElement(tag)
 n.textContent=text
 return n
}
function append(event,height){
 const [name,tone]=models[event.model]
 const phase=event.phase==='prompt'?'Prompt':'Reply'
 const a=part('a','')
 a.className='receipt-line'
 a.href='/models/#'+event.id
 a.title=event.id
 a.style.setProperty('--ink',tone)
 a.append(part('b',name),part('span',phase),part('code',event.id.slice(0,8)+'…'),part('small','#'+height+' ↗'))
 feed.querySelector('p')?.remove()
 feed.prepend(a)
 records.set(event.id,{a,height})
}
async function update(blocks){
 const end=blocks.at(-1)?.height
 if(!Number.isSafeInteger(end)||end<=head)return
 const first=head||end-1
 let rejected=0
 for(const b of blocks){
  if(head&&b.height<=head)continue
  if(!roster(b)){rejected++;continue}
  const fresh=b.height>first&&b.height>=end-1
  if(fresh&&b.action==='gpt2-inference'){
   const link=document.querySelector('.run-link')
   link.classList.add('run-active')
   setTimeout(()=>link.classList.remove('run-active'),4600)
  }
  if(fresh&&b.qwen_execution&&b.qwen_execution.kind!=='archive')pulse('qwen','Public')
  if(!Array.isArray(b.ai_activity))continue
  const phases=new Map()
  for(const e of b.ai_activity.slice(0,32)){
   if(!e||!Object.hasOwn(models,e.model)||records.has(e.id))continue
   try{
    if(!await verify(e,b)){rejected++;continue}
    append(e,b.height)
    if(fresh){
     const label=e.phase==='prompt'?'Prompt':'Reply'
     phases.set(e.model,phases.has(e.model)&&phases.get(e.model)!==label?'Prompt + reply':label)
    }
   }catch{rejected++}
  }
  for(const [key,phase] of phases)pulse(key,phase)
 }
 head=end
 for(const [id,r] of records){
  if(r.height<=end-100||records.size>16){r.a.remove();records.delete(id)}
 }
 if(!records.size)feed.replaceChildren(part('p','Waiting for the next prompt or reply.'))
 status.textContent='Through #'+end+' · '+(rejected?'Some entries could not be verified.':'Private chats stay out of this feed.')
}
window.addEventListener('arq-blocks',({detail})=>{
 queue=queue.then(()=>update(detail)).catch(()=>{status.textContent='Receipts unavailable. Retrying on the next block.'})
})
