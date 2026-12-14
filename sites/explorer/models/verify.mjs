import {sha3} from './sha3.mjs'
const bytes=s=>new TextEncoder().encode(s)
const hex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('')
function raw(x){
 if(!/^[0-9a-f]{64}$/.test(x))throw Error('Invalid digest')
 return Uint8Array.from(x.match(/../g),h=>parseInt(h,16))
}
const num=n=>[n&255,n>>8&255,n>>16&255,n>>24&255]
const h=(tag,...parts)=>raw(sha3(Uint8Array.from([...bytes('ARQ_QWEN_ANCHOR_V1'+tag),...parts.flatMap(p=>Array.from(p))])))
export async function verify(e,b){
 const list=b.qwen?.receipts
 if(!list||list.length!==b.qwen.count||list.length>32||new Set(list).size!==list.length||!list.includes(e.id)||!['prompt','reply'].includes(e.phase))return false
 const input=new Uint8Array([...bytes('ARQ_ACTIVITY_V1\0'+e.model+'\0'+e.phase+'\0'),...raw(e.value)])
 if(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',input)))!==e.id)return false
 let row=list.map((v,i)=>h('L',num(i),raw(v)))
 while(row.length>1){
  const next=[]
  for(let i=0;i<row.length;i+=2)next.push(h('N',row[i],row[i+1]||row[i]))
  row=next
 }
 return hex(h('R',num(list.length),row[0]))===b.qwen.root
}
