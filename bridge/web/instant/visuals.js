// Presentation only. The EVM flow owns the wallet, amounts, receipts and storage.
import {setRoute, showStep, leaveTransfer} from '../wave.js'
const el=id=>document.getElementById(id)
function watch(id,render,options={childList:true}){
 const target=el(id)
 new MutationObserver(render).observe(target,options)
 render()
}
export function mount(){
 el('how').onclick=()=>el('modal').showModal()
 el('close').onclick=()=>el('modal').close()
 const outbound=()=>el('from').textContent==='ARQ EVM'
 watch('from',()=>{
  const out=outbound()
  setRoute(out)
  el('token').textContent=out?'wGH0ST':'GH0ST'
  el('outToken').textContent=out?'GH0ST':'wGH0ST'
 })
 watch('receive',()=>{
  const value=el('receive')
  value.classList.toggle('zero',value.textContent==='—')
  value.classList.toggle('long',value.textContent.length>10)
 })
 watch('cert',()=>{
  const ready=el('cert').textContent.includes(' of 12 signed')
  el('cert').classList.toggle('ready',ready)
  el('bars').classList.toggle('on',ready)
  el('lights').hidden=!ready
 })
 watch('progress',()=>{
  const p=el('progress'),out=outbound()
  if(p.hidden)return leaveTransfer(out)
  const i=p.value
  const index=out?[0,0,1,2,4][i]:[0,0,1,2,5][i]
  showStep({out},index)
 },{attributes:true,attributeFilter:['value','hidden']})
}
