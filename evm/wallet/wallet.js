import {certify,fetchCertificate} from './certificates.mjs'
const verifiedBlock=async row=>certify(await fetchCertificate('/v1/blocks/'+row.height+'/finality/certificate.bin'),row)
import {chain,checkHead,checkReceiptRoster} from './roster.mjs'
import {getAddress,parseEther,formatEther,toQuantity,sha256} from 'ethers'
// Never let a saved bridge destination be used as an ordinary payment recipient.
const blocked=new Set(['5449db4e447375a75ecdea057adc3c244b91d09a1987b6cf8f105e375e27a014', 'e05991c4f505055057e7b9650f7ab0678f9e8523c864c8dfdc4ddbeafc93050b', 'af8058c91c26820bcda6f8a24fd079b2d27e8b9659591bbd06dd5af389337e78', '50dc25246e2fc39eda59e7e2915b09ec74d1e19de357200266656192287f1228', '510ac91842c1304f7e4eef5e04742cd9f6ad9bc9e93a6e935f68d0988bf9a0d7', 'd1e106a8b3da9f62ece781985fb3df379a6c5134ed455388eab521053d3bc7f6'])
const $=id=>document.getElementById(id)
const say=msg=>$('status').textContent=msg
const EVM='0x41525101', fee=1000000000n
const rpcUrl='https://rpc.arq.fyi'
const check=(ok,msg='Wallet or network changed. Reconnect before signing.')=>{if(!ok)throw Error(msg)}
let rabby,account,busy=false
const call=(method,params=[])=>rabby.request({method,params})
const read=async (url,options={},timeout=15000)=>{
 const r=await fetch(url,{...options,cache:'no-store',signal:AbortSignal.timeout(timeout)})
 if(r.status===404)return null
 check(r.ok,'Network temporarily unavailable. Check activity before retrying.')
 return r.json()
}
const paths=['/evm/rpc','/evm/rpc-alt']
let active=0
async function arq(method,params=[]){
 check(['eth_chainId','eth_getBlockByNumber','eth_getBalance','arq_accountPolicy','eth_getCode','eth_estimateGas','eth_getTransactionReceipt'].includes(method))
 const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}
 const first=active
 for(const i of [first,1-first]){
  let r
  try{
   r=await read(paths[i],options,3500)
   check(r?.id===1&&r.jsonrpc==='2.0'&&('result' in r||r.error),'Invalid RPC response.')
  }catch(e){
   if(i!==first)throw e
   continue
  }
  if(r.error?.message==='Head changed, retry'&&i===first)continue
  check(!r.error,r.error?.message||'ARQ RPC unavailable')
  active=i
  return r.result
 }
}
async function head(requireRecent=false){
 const [native,id,block]=await Promise.all([read('/v1/status'),arq('eth_chainId'),arq('eth_getBlockByNumber',['latest',false])])
 check(id===EVM&&native.chain===chain&&Math.abs(native.height-Number(block.number))<=2&&native.idle_block_target_seconds===5,'Check ARQ network status.')
 const row=await read('/evm/blocks/'+Number(block.number))
 checkHead(row)
 if(requireRecent)await verifiedBlock(row)
 check(block.hash==='0x'+row.root&&row.height===Number(block.number),'Block and native ARQ head disagree.')
 // A service heartbeat alone can stay fresh during validator restarts.
 if(requireRecent)check(Number.isFinite(row.proposed_at_unix)&&Math.abs(Date.now()-row.proposed_at_unix*1000)<30000,
  'ARQ is waiting for a fresh block. No transaction requested.')
 $('block').textContent='ARQ · #'+row.height+' · 8 of 12 required'
 return block
}
async function refresh(addr){
 const [v,policy]=await Promise.all([arq('eth_getBalance',[addr,'latest']),arq('arq_accountPolicy',[addr])])
 check(account===addr)
 $('balance').textContent=formatEther(v)
 $('policy').textContent=policy==='protected'?'Protected account · Dual approval required. Rabby alone cannot spend.':'Standard account · Rabby authorizes spending.'
 $('transfer').hidden=policy!=='standard'
 return BigInt(v)
}
async function pin(id,addr){
 check(account===addr&&(await call('eth_chainId')).toLowerCase()===id&&getAddress((await call('eth_accounts'))[0])===addr)
}
async function network(id,addr,typed=false){
 if((await call('eth_chainId')).toLowerCase()!==id){
  try{await call('wallet_switchEthereumChain',[{chainId:id}])}
  catch(e){
   if(id!==EVM||e.code===4001)throw e
   await call('wallet_addEthereumChain',[{chainId:EVM,chainName:'ARQ EVM',nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},rpcUrls:[rpcUrl,'https://arq.fyi/rpc']}])
   if((await call('eth_chainId')).toLowerCase()!==id)await call('wallet_switchEthereumChain',[{chainId:id}])
  }
 }
 await pin(id,addr)
 if(id===EVM){
  const b=await head(true)
  if(!typed)check((await call('eth_getBlockByNumber',[b.number,false]))?.hash===b.hash,'Rabby is connected to a different ARQ endpoint.')
 }
}
const wait=async fn=>{
 for(let i=0;i<100;i++){
  const result=await fn()
  if(result)return result
  await new Promise(resolve=>setTimeout(resolve,i<12?750:2750))
 }
 throw Error('Still waiting. Keep the transaction hash and check its status before retrying.')
}
function action(id,run){
 $(id).onclick=async()=>{
  if(busy)return
  busy=true
  const buttons=[...document.querySelectorAll('button')]
  buttons.forEach(b=>b.disabled=true)
  try{await run(account)}
  catch(e){say(e.code===4001?'Request declined.':String(e.shortMessage||e.message||e).slice(0,220))}
  finally{busy=false;buttons.forEach(b=>b.disabled=false)}
 }
}
window.addEventListener('eip6963:announceProvider',e=>{
 if(!rabby&&e.detail?.info?.rdns==='io.rabby'&&e.detail.provider?.isRabby)rabby=e.detail.provider
})
window.dispatchEvent(new Event('eip6963:requestProvider'))
action('connect',async()=>{
 if(!rabby&&window.ethereum?.isRabby)rabby=window.ethereum
 check(rabby,'Open this page in a browser with Rabby installed.')
 const addr=getAddress((await call('eth_requestAccounts'))[0])
 account=addr
 rabby.on('accountsChanged',()=>location.reload())
 $('account').textContent=addr
 $('to').value=addr
 await head()
 const v=await refresh(addr)
 $('controls').hidden=false
 $('connect').hidden=true
 $('send').open=v>0n
 say('Check your address before signing.')
})
action('switch',async addr=>{
 await network(EVM,addr)
 await refresh(addr)
 say('Rabby and ARQ agree on the latest block.')
})
async function submit(id,addr,tx,cap){
 check(id===EVM)
 await pin(id,addr)
 check(BigInt(tx.gas)*BigInt(tx.gasPrice)<=cap,'Gas exceeds the limit.')
 const nonce=await call('eth_getTransactionCount',[addr,'pending'])
 check(BigInt(nonce)===BigInt(await call('eth_getTransactionCount',[addr,'latest'])),'Pending transaction found. Wait before retrying.')
 await pin(id,addr)
 const request={...tx,from:addr,chainId:id,nonce}
 const send=()=>call('eth_sendTransaction',[request])
 const hash=await send()
 check(/^0x[0-9a-f]{64}$/i.test(hash),'Check your wallet activity before retrying.')
 $('tx').textContent=hash
 return hash
}
action('transfer',async addr=>{
 const to=getAddress($('to').value.trim())
 check(!/^0x0{38}/i.test(to)&&!/^0x41525101/i.test(to)&&!blocked.has(sha256(to).slice(2)),'Choose a regular EVM address.')
 const amount=$('amount').value.trim()
 check(/^\d{1,18}(\.\d{1,9})?$/.test(amount)&&parseEther(amount)>0n,'Enter a positive amount with up to nine decimal places.')
 const value=parseEther(amount)
 await network(EVM,addr)
 const before=await refresh(addr)
 check(before>=value+21000n*fee,'Balance must cover the amount and gas.')
 check(await arq('eth_getCode',[to,'latest'])==='0x','Contract payments require a contract interface.')
 const tx={to,value:toQuantity(value),gasPrice:toQuantity(fee),gas:'0x5208',data:'0x'}
 check(BigInt(await arq('eth_estimateGas',[{...tx,from:addr}]))===21000n,'Gas estimate changed.')
 say('Review '+amount+' wGH0ST to '+to+' and 0.000021 wGH0ST gas in Rabby.')
 const hash=await submit(EVM,addr,tx,100000000000000n)
 say('Waiting for the ARQ quorum.')
 const r=await wait(()=>arq('eth_getTransactionReceipt',[hash]))
 const row=await read('/evm/blocks/'+Number(r.blockNumber))
 checkReceiptRoster(row)
 const certified=await verifiedBlock(row)
 check(row.height===Number(r.blockNumber)&&row.evm.transactionHash===hash&&r.transactionHash===hash&&r.blockHash==='0x'+row.root&&r.status==='0x1'&&getAddress(r.from)===addr&&getAddress(r.to)===to&&BigInt(row.evm.transaction.value)===value&&row.fee_asset==='wGH0ST'&&BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice)===21000n*fee,'Receipt mismatch. Check the transaction before retrying.')
 const after=await refresh(addr)
 say('Confirmed in ARQ block '+row.height+' with '+certified.seats.length+' of 12 validator signatures. Gas paid · 0.000021 wGH0ST.'+(after===before-21000n*fee-(to===addr?0n:value)?' Balance verified.':' Check account activity for other changes.'))
})
head().then(()=>{$('connect').disabled=false}).catch(e=>say(e.message))
setInterval(()=>{if(!busy)head().then(()=>{$('connect').disabled=false;if(account)return refresh(account)}).catch(()=>{$('block').textContent='Reconnecting…'})},10000)
