import { AuthClient, MemoryCredentialStorage, MemoryStateStorage } from '@icp-sdk/auth/client'

// II only identifies a dashboard profile. Session keys never leave this page.
let client,run=0
function forget(){
 run++
 client?.dispose()
 client=undefined
}
async function login(provider) {
 if(!['apple','google'].includes(provider))throw Error('Unknown provider')
 forget()
 const id=run
 const instance=client=new AuthClient({
  openIdProvider:provider,credentialStorage:new MemoryCredentialStorage(),
  stateStorage:new MemoryStateStorage(),agentOptions:{host:'https://icp-api.io'},
  windowOpenerFeatures:'popup,width=510,height=750',prompt:'login'
 })
 try{
  const identity=await instance.signIn({maxTimeToIdle:900000000000n,maxTimeToLive:3600000000000n})
  const p=identity.getPrincipal()
  if(run!==id||!instance.isAuthenticated()||p.isAnonymous())throw Error('Expired')
  const profile=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('gh0st-wallet/ii/v1/'+p.toText()))
  if(run!==id)throw Error('Cancelled')
  return Array.from(new Uint8Array(profile),b=>b.toString(16).padStart(2,'0')).join('')
 }catch{if(id===run)forget();throw Error('Sign-in closed. Try again or use your wallet passkey.')}
}
async function logout(){
 const old=client;client=undefined;run++
 if(!old)return
 try{await old.signOut()}finally{old.dispose()}
}
window.ghostIdentity=Object.freeze({login,logout,forget,active:()=>client?.isAuthenticated()===true})
