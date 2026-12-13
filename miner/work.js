// A share belongs to one challenge and one ARQ recipient. Mining never needs a key.
import {sha3_256} from '@noble/hashes/sha3.js'
export const valid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)&&!/^0+$/.test(s)
export const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
export const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
export function engine(seed,address) {
 if(!valid(seed)||!valid(address))throw Error('Invalid job or ARQ address')
 const prefix=sha3_256.create().update(new TextEncoder().encode('ARQ/WORK/TRIAL/1/'+seed+'/'+address+'/'))
 const counter=new Uint8Array(8), view=new DataView(counter.buffer)
 return nonce=>{
  if(!Number.isSafeInteger(nonce)||nonce<0)throw Error('Invalid nonce')
  view.setBigUint64(0,BigInt(nonce),true)
  return prefix.clone().update(counter).digest()
 }
}
export const meets=hash=>hash[0]===0&&hash[1]<8 // 13 zero bits
export function search(hash,start,ms=12){
 let n=start,found=[],last
 const end=performance.now()+ms
 do{
  for(let i=0;i<64;i++){
   last=hash(n)
   if(meets(last))found.push({nonce:n,hash:hex(last)})
   n++
  }
 }while(performance.now()<end)
 return {n,found,last:hex(last)}
}
export function verify(seed,address,proof){
 const raw=engine(seed,address)(proof.nonce)
 return meets(raw)&&proof.hash===hex(raw)
}
