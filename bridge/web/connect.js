import {check,valid} from './route.js'
const origin=location.origin
let detected=false
const pending=new Map()
window.addEventListener('message',e=>{
 if(e.source!==window||e.origin!==origin)return
 if(e.data?.channel==='GH0ST:available'&&e.data.version===1)detected=true
 if(e.data?.channel==='GH0ST:response')pending.get(e.data.id)?.(e.data)
})
window.postMessage({channel:'GH0ST:discover'},origin)
export const available=()=>detected||typeof window.arq?.request==='function'
export async function request(method,request){
 check(available(),'Connect GH0ST Wallet or an ARQ-compatible wallet.')
 const r=detected?await new Promise((resolve,reject)=>{
  const id=crypto.randomUUID()
  const timeout=setTimeout(()=>{pending.delete(id);reject(Error('Wallet request expired.'))},155000)
  pending.set(id,msg=>{pending.delete(id);clearTimeout(timeout);resolve(msg)})
  window.postMessage({channel:'GH0ST:request',id,method,request},origin)
 }):await window.arq.request({method,params:request?[request]:[]})
 if(r?.error)throw Error(String(r.error).slice(0,160))
 check(valid(r?.address),'Wallet returned an invalid ARQ address.')
 return r
}
export async function withdraw(j,ac,chain,escrow){
 const r=await request('arq_signWithdrawal',{chain,escrow,sender:j.arq,recipient:j.addr,amount:j.n,nonce:ac.nonce,register:!ac.registered})
 check(r.address===j.arq&&Array.isArray(r.wires)&&r.wires.length===(ac.registered?1:2),'Unexpected wallet response.')
 return r.wires.map(s=>{
  check(typeof s==='string'&&s.length<7400,'Invalid transaction size.')
  return Uint8Array.from(atob(s),c=>c.charCodeAt(0))
 })
}
