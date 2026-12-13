import {random,valid,verify} from './work.js'
export const endpoint='http://127.0.0.1:7331'
export async function connect(address,pool){
 const request=async(path,data)=>{
  const res=await fetch(endpoint+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(4000)})
  if(!res.ok)throw Error('Pool rejected the request. Restart the session.')
  const msg=await res.json()
  if(msg.trial!==true)throw Error('Unexpected pool response')
  return msg
 }
 const seed=pool?(await request('/job',{address})).seed:random()
 if(!valid(seed))throw Error('Invalid challenge')
 let last=-1
 return {seed,async submit(proof){
   if(proof.nonce<=last||!verify(seed,address,proof))throw Error('Invalid share')
   last=proof.nonce
   if(pool&&!(await request('/share',{address,seed,...proof})).accepted)throw Error('Share rejected')
 },async estimate(){
   if(!pool)return null
   const {units}=await request('/estimate',{address})
   return (Number(units)/1e9).toFixed(4)
 }}
}
