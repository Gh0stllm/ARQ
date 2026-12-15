import { chain, valid, check, encrypt, parse, unlock } from '../installed/src/vault.js'
import { createReceivingKey,receivingAddress } from '../installed/vendor/arq-native.mjs'
import {primarySigner,previousSigner} from '../signer-origins.js'
export const exact=location.origin===previousSigner?previousSigner:primarySigner
const bytes=n=>crypto.getRandomValues(new Uint8Array(n))
const encoder=new TextEncoder()
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
function unpack(s,len){
 check(typeof s==='string'&&s.length<=6000,'Invalid vault')
 const a=Uint8Array.from(atob(s),c=>c.charCodeAt(0))
 check((len?a.length===len:a.length>0&&a.length<=1024)&&b64(a)===s,'Invalid vault')
 return a
}
const salt=encoder.encode('GH0ST ARQ / signer / passkey v1 / '+chain)
const keyFor=(a)=>'arq.web.v1.'+a
export const accounts=()=>Object.keys(localStorage).filter(k=>k.startsWith(keyFor(''))).map(k=>k.slice(keyFor('').length)).filter(valid)
function available(){
 check(location.origin===exact&&window.top===window&&window.isSecureContext,'Open the official GH0ST signer.')
 check(window.PublicKeyCredential&&navigator.credentials&&navigator.locks,'Update your browser or use the installed wallet.')
}
function validate(cred,challenge,kind){
 check(cred&&cred.type==='public-key','No passkey selected.')
 const client=JSON.parse(new TextDecoder().decode(cred.response.clientDataJSON))
 check(client.origin===exact&&client.crossOrigin!==true&&client.type===kind&&
  client.challenge===b64(challenge).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),'Passkey request did not match.')
 if(kind==='webauthn.get')check((new Uint8Array(cred.response.authenticatorData)[32]&5)===5,'Verify with your device to unlock.')
}
async function assertion(id){
 available()
 const challenge=bytes(32)
 const c=await navigator.credentials.get({publicKey:{challenge,rpId:location.hostname,
  timeout:90000,userVerification:'required',allowCredentials:[{type:'public-key',id:unpack(id)}],
  extensions:{prf:{eval:{first:salt}}}}})
 validate(c,challenge,'webauthn.get')
 check(b64(c.rawId)===id,'Choose the passkey for this wallet.')
 const material=c.getClientExtensionResults().prf?.results?.first
 check(material?.byteLength===32,'This passkey cannot encrypt wallets. Choose a passkey with PRF support or use the installed wallet.')
 try{return await crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt'])}
 finally{new Uint8Array(material).fill(0)}
}
export async function enroll(){
 available()
 const label='GH0ST '+hex(bytes(4))
 const challenge=bytes(32)
 const credential=await navigator.credentials.create({publicKey:{
  challenge,rp:{name:'GH0ST Wallet · ARQ',id:location.hostname},
  user:{id:bytes(32),name:label,displayName:label},
  pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
  timeout:90000,attestation:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},
  extensions:{prf:{}}
 }})
 validate(credential,challenge,'webauthn.create')
 check(credential.getClientExtensionResults().prf?.enabled!==false,'This passkey has no encryption support. Try another device or the installed wallet.')
 return b64(credential.rawId)
}
function options(v){
 return {name:'AES-GCM',iv:unpack(v.iv,12),additionalData:encoder.encode(JSON.stringify(['GH0ST/ARQ/web-v1',chain,v.address,v.credential,v.profile]))}
}
async function unwrap(v,key){
 let secret
 try{
  secret=new Uint8Array(await crypto.subtle.decrypt(options(v),key,unpack(v.sealed,4049)))
  check(receivingAddress(secret)===v.address,'Account mismatch.')
  return secret
 }catch{secret?.fill(0);throw Error('Passkey or encrypted wallet did not match. Restore from your recovery kit.')}
}
export function load(a){
 check(valid(a),'Invalid address.')
 const raw=localStorage.getItem(keyFor(a))
 check(raw&&raw.length<8000,'Wallet unavailable in this browser. Restore from your recovery kit.')
 const v=JSON.parse(raw)
 check(v.address===a&&(v.profile===''||valid(v.profile)),'Unexpected account.')
 return v
}
export async function access(v,fn){
 const key=await assertion(v.credential)
 check(load(v.address).sealed===v.sealed,'Wallet changed. Reopen it.')
 const sk=await unwrap(v,key)
 try{return await fn(sk)}finally{sk.fill(0)}
}
export async function portable(secret){
 const code=hex(bytes(32))
 const recovery={...await encrypt(secret,code),webRecovery:1}
 return {code,recovery}
}
export async function readKit(file,code){
 check(file&&file.size<9000,'Choose your encrypted GH0ST backup.')
 const text=await file.text()
 code=code.trim().toLowerCase()
 check(JSON.parse(text).webRecovery===1&&/^[a-f0-9]{64}$/.test(code),'Use a web wallet backup and the separate 64-character code.')
 const v=parse(text)
 const sk=await unlock(v,code)
 try{return {address:v.address,code,recovery:{...v,webRecovery:1}}}finally{sk.fill(0)}
}
export async function seal(credential,profile,kit){
 const key=await assertion(credential)
 const secret=kit?await unlock(kit.recovery,kit.code):createReceivingKey()
 try{
  const address=receivingAddress(secret)
  const v={address,profile,credential,iv:b64(bytes(12))}
  v.sealed=b64(await crypto.subtle.encrypt(options(v),key,secret))
  const test=await unwrap(v,key);test.fill(0)
  return {v,kit:kit||await portable(secret)}
 }finally{secret.fill(0)}
}
export async function save(v,replacing){
 return navigator.locks.request('arq-'+v.address,async()=>{
  const existing=localStorage.getItem(keyFor(v.address))
  check(replacing?existing===replacing:!existing,'An account already exists or changed in this browser.')
  const data=JSON.stringify(v)
  localStorage.setItem(keyFor(v.address),data)
  check(localStorage.getItem(keyFor(v.address))===data,'Could not save this wallet.')
 })
}
