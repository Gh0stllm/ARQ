const chain=()=>({
 chainId:'0x41525101',chainName:'ARQ EVM',
 nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},
 rpcUrls:['https://rpc.arq.fyi'],blockExplorerUrls:['https://explorer.arq.fyi']
})
const providers=new Map()
let panel,dialog,pending=false,opening=false
function include(provider,label){
 if(!provider||typeof provider.request!=='function'||providers.size>=20)return
 if(!providers.has(provider))providers.set(provider,String(label||'Browser wallet').slice(0,44))
}
window.addEventListener('eip6963:announceProvider',({detail})=>{
 include(detail?.provider,detail?.info?.name)
 if(panel&&!pending)render()
})
function discover(){
 window.dispatchEvent(new Event('eip6963:requestProvider'))
 const eth=window.ethereum
 if(Array.isArray(eth?.providers))for(const p of eth.providers)include(p,p.isRabby?'Rabby':p.isMetaMask?'MetaMask':null)
 if(!providers.size)include(eth,eth?.isRabby?'Rabby':null)
 render()
}
function render(){
 const choices=panel.querySelector('#providers')
 const buttons=Array.from(providers,([provider,name])=>{
  const button=document.createElement('button')
  button.type='button';button.className='pill outline'
  button.textContent='Add ARQ to '+name
  button.onclick=()=>add(provider)
  button.disabled=pending
  return button
 })
 if(buttons.length)buttons[0].className='pill gold'
 choices.replaceChildren(...buttons)
 if(!buttons.length)panel.querySelector('#result').textContent='No EVM wallet detected. Open this page in your wallet browser or add the network manually.'
 else if(panel.querySelector('#result').textContent.startsWith('No EVM'))panel.querySelector('#result').textContent='Review the details below before accepting.'
}
async function add(provider){
 if(pending)return
 pending=true
 const result=panel.querySelector('#result')
 result.textContent='Review ARQ EVM in your wallet.'
 render()
 try{
  const reply=await provider.request({method:'wallet_addEthereumChain',params:[chain()]})
  result.textContent=reply===null?'Network request accepted. Select ARQ EVM in your wallet.':'Check your wallet’s network list for ARQ EVM.'
 }catch(e){
  result.textContent=Number(e?.code)===4001?'Request cancelled.':Number(e?.code)===-32002?'A request is already open in your wallet.':'Check for ARQ EVM in your network list or use the settings below.'
 }finally{pending=false;render()}
}
function setup(el){
 panel=el
 for(const field of panel.querySelectorAll('dd')){
  const value=field.textContent,button=document.createElement('button')
  button.textContent='Copy';button.type='button'
  button.setAttribute('aria-label','Copy '+field.previousElementSibling.textContent)
  button.onclick=async()=>{
   try{await navigator.clipboard.writeText(value);button.textContent='Copied'}
   catch{panel.querySelector('#result').textContent='Select the value and copy it manually.'}
   setTimeout(()=>button.textContent='Copy',1600)
  }
  field.append(button)
 }
 discover()
 window.addEventListener('ethereum#initialized',discover,{once:true})
}
async function openNetwork(e){
 if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!window.HTMLDialogElement)return
 e.preventDefault()
 if(opening)return
 if(dialog){discover();dialog.showModal();return}
 opening=true
 try{
  const res=await fetch('/network/',{signal:AbortSignal.timeout(4000)})
  if(!res.ok)throw Error()
  const card=new DOMParser().parseFromString(await res.text(),'text/html').querySelector('main.setup')
  const box=document.createElement('dialog')
  box.className='network-dialog';box.setAttribute('aria-labelledby','setup-title')
  const close=document.createElement('button')
  close.type='button';close.className='round';close.setAttribute('aria-label','Close');close.textContent='×'
  close.onclick=()=>box.close()
  card.querySelector('.setup-heading').append(close)
  box.append(card);document.body.append(box);setup(card)
  box.showModal();dialog=box
 }catch{location.assign('/network/')}
 finally{opening=false}
}
if(document.querySelector('main.setup'))setup(document.querySelector('main.setup'))
else document.querySelectorAll('a[href="/network/"]').forEach(link=>link.addEventListener('click',openNetwork))
