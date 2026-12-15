// Public keys from the authenticated mainnet handover. Never accept keys from an RPC.
import pins from './mainnet-public.json' with {type:'json'}
import {chain,verifyEpochBlock} from '../epoch-certificate.mjs'
import {sha3_256} from '@noble/hashes/sha3.js'
import {bytesToHex as hex,utf8ToBytes} from '@noble/hashes/utils.js'
export const escrow='832702ba2a6f584dd1fbb8c6659b766fb192a348'
export const first=79125
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const keys={legacy:decode(pins.legacy),category:decode(pins.category)}
const id=bytes=>hex(sha3_256(bytes))
const check=(ok,why)=>{if(!ok)throw Error(why||'Invalid mainnet certificate.')}
const starts=(b,label)=>utf8ToBytes(label).every((c,i)=>b[i]===c)
const value=b=>BigInt('0x'+hex(b.slice().reverse())).toString()
const maxProof=2097152
export async function fetchCertificate(path){
 const r=await fetch(path,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)})
 check(r.ok,'ARQ certificate unavailable. Please retry.')
 const rd=r.body.getReader(),parts=[]
 let n=0
 try{
  for(;;){
   const p=await rd.read()
   if(p.done)break
   n+=p.value.length
   check(n<=maxProof,'Large certificate. Use the full archive verifier.')
   parts.push(p.value)
  }
 }finally{await rd.cancel().catch(()=>{})}
 const bytes=new Uint8Array(n)
 let offset=0
 for(const part of parts){bytes.set(part,offset);offset+=part.length}
 return bytes
}
export function certify(bytes,s){
 check(pins.first===first&&s.chain===chain&&Number.isSafeInteger(s.height)&&s.height>=first,'Wrong ARQ key epoch.')
 const r=verifyEpochBlock(bytes,s.height,keys,pins)
 check(r.root===s.root,'ARQ block root mismatch.')
 const start=41+r.body.length+r.legacy*3312
 const seats=Array.from({length:r.strong},(_,i)=>bytes[start+i*34622+202]).sort((x,y)=>x-y)
 return {root:r.root,height:r.height,seats,body:r.body}
}
// Attest the block root. Account balances and nonces are still read from the RPC.
export async function checkSnapshot(s,origin=''){
 check(Number.isSafeInteger(s.height)&&s.height>=first&&s.instant_escrow===escrow,'Check the ARQ network and bridge.')
 const proof=await fetchCertificate(origin+'/v1/blocks/'+s.height+'/finality/certificate.bin')
 return certify(proof,s).seats
}
function transfer(body,tx){
 let b=body
 if(starts(b,'ARQ_QWEN_PAY_1ARQQ1')||starts(b,'ARQ_QWEN_PAY_2ARQQ1'))b=b.subarray(55)
 const v2=starts(b,'ARQ_TRANSFER_BATCH_V2')
 if(!v2&&!starts(b,'ARQ_TRANSFER_BATCH_V1')){
  check(b===body&&id(b)===tx,'Transaction does not match this certificate.')
  return b
 }
 const view=new DataView(b.buffer,b.byteOffset,b.length)
 const count=v2?view.getUint16(21,true):view.getUint8(21)
 check(v2?count>=4&&count<=10000:count>=1&&count<=3)
 let p=v2?23:22,match
 for(let i=0;i<count;i++){
  const n=view.getUint32(p,true);p+=4
  check(n>0&&n<=60000&&p+n<=b.length&&b[p+114]===1)
  const row=b.subarray(p,p+n)
  if(id(row)===tx){check(!match);match=row}
  p+=n
 }
 check(p===b.length&&match,'No matching transfer in this batch.')
 return match
}
export function verifiedPayment(tx,s,bytes){
 const {height,root,seats,body}=certify(bytes,s)
 const r={tx,height,root,seats,total:12}
 if(starts(body,'ARQ_GH0ST_DEPOSIT_V1')){
  check(id(body)===tx&&body.length===121&&body[20]===3&&hex(body.subarray(21,41))===escrow,'Wrong deposit or escrow.')
  return {...r,kind:'ARQ credit',sender:'Robinhood escrow · 0x'+escrow,recipient:hex(body.subarray(41,73)),amount:value(body.subarray(73,89)),asset:'wGH0ST'}
 }
 const b=transfer(body,tx),tag=b[114]
 check(b[0]===1&&b[1]===0&&hex(b.subarray(2,34))===chain&&[1,9,10].includes(tag),'Unsupported payment type.')
 if(tag!==1)check(hex(b.subarray(115,135))===escrow,'Wrong payment escrow.')
 const p=tag===1?115:135,end=p+(tag===10?20:32),auth=end+16
 check(b.length===auth+1+({1:3309,2:16224,3:19533})[b[auth]],'Invalid payment framing.')
 return {...r,kind:tag===10?'ARQ burn':'Payment',sender:hex(b.subarray(34,66)),recipient:(tag===10?'0x':'')+hex(b.subarray(p,end)),amount:value(b.subarray(end,auth)),asset:tag===1?'ARQ':'wGH0ST'}
}
