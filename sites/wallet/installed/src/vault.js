import {receivingAddress} from '../vendor/arq-native.mjs'
export const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
export const escrow='832702ba2a6f584dd1fbb8c6659b766fb192a348'
export const valid=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)&&!/^0+$/.test(s)
export const check=(test,msg)=>{if(!test)throw Error(msg)}
const enc=new TextEncoder()
const base64=a=>btoa(String.fromCharCode(...new Uint8Array(a)))
function bytes(s,n){
 check(typeof s==='string'&&s.length===4*Math.ceil(n/3),'Invalid backup field.')
 const out=Uint8Array.from(atob(s),c=>c.charCodeAt(0))
 check(out.length===n&&base64(out)===s,'Invalid backup encoding.')
 return out
}
async function derive(pass,salt){
 const b=enc.encode(pass)
 try{
  const m=await crypto.subtle.importKey('raw',b,'PBKDF2',false,['deriveKey'])
  return await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 }finally{b.fill(0)}
}
const algo=(address,iv)=>({name:'AES-GCM',iv,additionalData:enc.encode('GH0ST/ARQ/1/'+chain+'/'+address)})
export async function encrypt(secret,pass){
 check(pass.trim().length>=14&&pass.length<=256,'Use at least 14 characters for this password.')
 const address=receivingAddress(secret)
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
 const key=await derive(pass,salt)
 const sealed=await crypto.subtle.encrypt(algo(address,iv),key,secret)
 return {format:'GH0ST-ARQ-1',chain,address,salt:base64(salt),iv:base64(iv),sealed:base64(sealed)}
}
export function parse(text){
 check(text.length<9000,'Backup is too large.')
 const {format,chain:id,address,salt,iv,sealed}=JSON.parse(text)
 check(format==='GH0ST-ARQ-1'&&id===chain&&valid(address),'Expected a GH0ST ARQ backup.')
 bytes(salt,16);bytes(iv,12);bytes(sealed,4049)
 return {format,chain,address,salt,iv,sealed}
}
export async function unlock(v,pass){
 let raw
 try{
  const key=await derive(pass,bytes(v.salt,16))
  raw=new Uint8Array(await crypto.subtle.decrypt(algo(v.address,bytes(v.iv,12)),key,bytes(v.sealed,4049)))
  check(receivingAddress(raw)===v.address,'Account mismatch.')
  return raw
 }catch{raw?.fill(0);throw Error('Could not unlock. Check your password and backup.')}
}
// The bridge popup and wallet page share this origin only inside the packaged extension.
export const vaultId=a=>'ghost.arq.v1.'+a
export const selectedId='ghost.arq.selected.v1'
