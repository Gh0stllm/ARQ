// A single writer per account guards both the hub and extension bridge tabs.
export const activityId=a=>'arq.history.v1.'+a
export function historyFor(a){return JSON.parse(localStorage.getItem(activityId(a))||'[]')}
export function reserve(a,...jobs){
 const rows=historyFor(a)
 localStorage.setItem(activityId(a),JSON.stringify([...jobs,...rows.filter(x=>!jobs.some(j=>j.tx===x.tx))].slice(0,60)))
}
export function unused(a,nonce,height){
 if(historyFor(a).some(j=>j.nonce===nonce&&j.expiry>=height))
  throw Error('A submission with this nonce is still valid. Check Activity before trying again.')
}
export function exclusive(a,fn){
 if(!navigator.locks)throw Error('Update this browser or WebView to sign safely.')
 return navigator.locks.request('arq-'+a,{ifAvailable:true},lock=>{
  if(!lock)throw Error('Another wallet tab is signing. Check Activity before continuing.')
  return fn()
 })
}
export async function limitedJSON(r){
 if(!r.ok)throw Error('ARQ request failed.')
 const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let text='',n=0
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)return JSON.parse(text+decoder.decode())
   if((n+=value.length)>128000)throw Error('ARQ response too large.')
   text+=decoder.decode(value,{stream:true})
  }
 }finally{await reader.cancel().catch(()=>{})}
}
