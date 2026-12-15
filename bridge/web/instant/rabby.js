// Used by both the standalone network button and the existing ARQ return flow.
export const arq='0x41525101'
export const arqNetwork=()=>({
 chainId:arq,chainName:'ARQ EVM',
 nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},
 rpcUrls:['https://rpc.arq.fyi'],blockExplorerUrls:['https://explorer.arq.fyi']
})

export function mountRabby(isBusy){
 const button=document.getElementById('addRabby')
 const status=document.getElementById('networkStatus')
 const go=document.getElementById('go')
 let announced,pending=false
 window.addEventListener('eip6963:announceProvider',({detail})=>{
  if(detail?.info?.rdns==='io.rabby'&&detail.provider?.isRabby)announced=detail.provider
 })
 const discover=()=>{
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  return announced || (window.ethereum?.isRabby?window.ethereum:
   window.ethereum?.providers?.find?.(provider=>provider?.isRabby))
 }
 discover()
 const manual='ARQ EVM · Chain ID '+Number(arq)+' · wGH0ST · https://rpc.arq.fyi'
 const active=async provider=>{
  try{return BigInt(await provider.request({method:'eth_chainId'}))===BigInt(arq)}
  catch{return false}
 }
 button.onclick=async()=>{
  if(isBusy()||pending)return
  const provider=discover()
  if(typeof provider?.request!=='function'){
   status.textContent='Open this page in a browser with Rabby, or add a custom network in Rabby. '+manual
   return
  }
  pending=true
  button.disabled=go.disabled=true
  status.textContent='Checking Rabby…'
  try{
   if(await active(provider)){status.textContent='ARQ EVM is already active in Rabby.';return}
   status.textContent='Review ARQ EVM in Rabby. '+manual
   await provider.request({method:'wallet_addEthereumChain',params:[arqNetwork()]})
   status.textContent=await active(provider)?'ARQ EVM is active in Rabby.':'ARQ EVM is available in Rabby. Select it in the network list.'
  }catch(e){
   const code=Number(e?.code)
   status.textContent=code===4001?'Network request cancelled.':
    code===-32002?'A request is already open in Rabby.':
    code===4100?'Connect Rabby first, then try again.':
    'Check your Rabby network list. To add ARQ manually, use '+manual
  }finally{
   pending=false
   button.disabled=go.disabled=isBusy()
  }
 }
 return ()=>pending
}
