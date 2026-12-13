'use strict'
const $=q=>document.querySelector(q)
const rpc=async(method,...params)=>{
 const res=await fetch('/rabby/rpc',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(4500)})
 const msg=await res.json()
 if(!res.ok||msg.error)throw Error('unavailable')
 return msg.result
}
let timer
function row(target,name,value){
 const button=document.createElement('button')
 button.type='button'
 button.className='row'
 const key=document.createElement('b'),text=document.createElement('span')
 key.textContent=name
 text.textContent=value
 button.append(key,text)
 button.onclick=async()=>{
  try{await navigator.clipboard.writeText(value);$('output').textContent='Copied '+name}
  catch{$('output').textContent='Select and copy manually'}
  $('output').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>{$('output').hidden=true},1800)
 }
 $(target).append(button)
}
row('#rows','Network','ARQ Watch')
row('#rows','RPC URL',location.origin+'/rabby/rpc')
row('#rows','Chain ID','4280913')
row('#rows','Symbol','ARQ')
row('#asset','wGH0ST','0x4152510000000000000000000000000000000001')
async function update(){
 try{
  const f=await rpc('arq_getFinality')
  $('#head').textContent='●  #'+f.height+'  /  '+f.seats.length+' validators'
 }catch{$('#head').textContent='Live view unavailable'}
}
update()
setInterval(update,5000)
let generation=0
$('#native').oninput=()=>{generation++;$('#result').replaceChildren()}
$('form').onsubmit=async e=>{
 e.preventDefault()
 const n=++generation
 const native=$('#native').value.trim().replace(/^0x/i,'').toLowerCase()
 const result=$('#result')
 result.replaceChildren()
 if(!/^[0-9a-f]{64}$/.test(native)){
  result.textContent='Enter the full 32-byte public ARQ address.'
  return
 }
 try{
  const a=await rpc('arq_getWatchAddress',native)
  const info=await rpc('arq_getAccount',a)
  if(generation!==n)return
  if(!info||info.id!==native){result.textContent='No matching account in the latest certified state.';return}
  const amount=x=>(BigInt(x)/1000000000n).toLocaleString('en-US')+'.'+(BigInt(x)%1000000000n).toString().padStart(9,'0')
  result.textContent=amount(info.native)+' ARQ  ·  '+amount(info.wrapped)+' wGH0ST'
  row('#result','Watch only',a)
 }catch{if(generation===n)result.textContent='No current certified view. Try again shortly.'}
}
