import {getBytes,hexlify,keccak256} from 'ethers'
import {address,check,keys} from './keys.mjs'
const text=s=>new TextEncoder().encode(s)
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const encode=a=>btoa(String.fromCharCode(...new Uint8Array(a)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const fmt='GH0ST-ARQ-Protected-1'
const context=v=>text(JSON.stringify([fmt,v.account,v.publicKeyHash,v.credential||'recovery']))
const keyOf=secret=>crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt','decrypt'])
const aes=v=>({name:'AES-GCM',iv:decode(v.iv),additionalData:context(v)})
function validate(c,challenge,type){
 const d=JSON.parse(new TextDecoder().decode(c.response.clientDataJSON))
 check(c.type==='public-key'&&d.type===type&&d.origin===location.origin&&!d.crossOrigin&&
  d.challenge===encode(challenge).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_'),'Invalid passkey response.')
}
async function passkey(id){
 const challenge=random(32)
 const c=await navigator.credentials.get({publicKey:{challenge,rpId:location.hostname,timeout:90000,
  userVerification:'required',allowCredentials:[{type:'public-key',id:decode(id)}],
  extensions:{prf:{eval:{first:text('GH0ST/ARQ EVM/protected/v1')}}}}})
 validate(c,challenge,'webauthn.get')
 check(encode(c.rawId)===id&&(new Uint8Array(c.response.authenticatorData)[32]&5)===5,'Wrong passkey or device verification.')
 const key=c.getClientExtensionResults().prf?.results?.first
 check(key?.byteLength===32,'Choose a passkey with PRF support.')
 try{return await keyOf(key)}finally{new Uint8Array(key).fill(0)}
}
async function seal(seed,key,credential,publicKeyHash){
 const v={format:fmt,account:address(seed),publicKeyHash,iv:encode(random(12)),credential}
 v.cipher=encode(await crypto.subtle.encrypt(aes(v),key,seed))
 return v
}
async function decrypt(v,key){
 check(v?.format===fmt&&decode(v.iv).length===12&&decode(v.cipher).length===176,'Invalid recovery kit.')
 const seed=new Uint8Array(await crypto.subtle.decrypt(aes(v),key,decode(v.cipher)))
 try{check(address(seed)===v.account,'Address mismatch.');return seed}catch(e){seed.fill(0);throw e}
}
export async function protect(seed,publicKeyHash){
 const challenge=random(32),label='GH0ST EVM '+address(seed).slice(-6)
 const c=await navigator.credentials.create({publicKey:{challenge,timeout:90000,rp:{name:'GH0ST Wallet',id:location.hostname},
  user:{id:random(32),name:label,displayName:label},attestation:'none',extensions:{prf:{}},
  pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
  authenticatorSelection:{userVerification:'required',residentKey:'required'}}})
 validate(c,challenge,'webauthn.create')
 const id=encode(c.rawId),key=await passkey(id)
 const v=await seal(seed,key,id,publicKeyHash)
 const test=await decrypt(v,key)
 try{check(keccak256(test)===keccak256(seed),'Vault verification failed.')}finally{test.fill(0)}
 return v
}
export async function create(){
 const seed=random(160),code=random(32)
 try{
  const hash=await keys(seed,({commitment})=>commitment)
  const v=await protect(seed,hash)
  const kit=await seal(seed,await keyOf(code),null,hash)
  return {v,kit,code:hexlify(code).slice(2)}
 }finally{seed.fill(0);code.fill(0)}
}
export async function recover(kit,code,fn){
 check(kit?.credential===null&&/^[a-f0-9]{64}$/.test(code),'Check the recovery file and 64-character code.')
 const bytes=getBytes('0x'+code)
 try{
  const seed=await decrypt(kit,await keyOf(bytes))
  try{
   const hash=await keys(seed,k=>k.commitment)
   check(kit.publicKeyHash===hash,'Recovery key mismatch.')
   return await fn(seed,hash)
  }finally{seed.fill(0)}
 }finally{bytes.fill(0)}
}
export async function unlock(v,fn){
 const seed=await decrypt(v,await passkey(v.credential))
 try{return await keys(seed,async k=>{
  check(k.commitment===v.publicKeyHash,'Wallet mismatch.')
  return await fn(k)
 })}finally{seed.fill(0)}
}
