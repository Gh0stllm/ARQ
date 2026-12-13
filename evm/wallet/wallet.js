import {getAddress,keccak256,parseEther,formatEther,toQuantity,hexlify,toUtf8Bytes} from 'ethers'
import {box,token,abi,verifyRH,chain} from '../../bridge/web/route.js'
const $=id=>document.getElementById(id)
const say=msg=>$('status').textContent=msg
const EVM='0x41525101', RH='0x1237', fee=1000000000n
const rpcUrl='https://vmi3773799.contaboserver.net/evm/rpc'
const escrowHash='0x9059cd0bc8341c3a98f47d26c255e539ae0a85f077ce9940a6b5e99c0aa3f237'
const prefix=hexlify(toUtf8Bytes('ARQ-EVM-0001'))
const check=(ok,msg='Wallet or network changed. Reconnect before signing.')=>{if(!ok)throw Error(msg)}
let rabby,account,busy=false
const call=(method,params=[])=>rabby.request({method,params})
const read=async (url,options={})=>{
 const r=await fetch(url,{...options,cache:'no-store',signal:AbortSignal.timeout(15000)})
 if(r.status===404)return null
 check(r.ok,'Network temporarily unavailable. Check activity before retrying.')
 return r.json()
}
async function arq(method,params=[]){
 const r=await read('/evm/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
 check(r&&!r.error,r?.error?.message||'ARQ RPC unavailable')
 return r.result
}
async function head(){
 const [native,id,block]=await Promise.all([read('/v1/status'),arq('eth_chainId'),arq('eth_getBlockByNumber',['latest',false])])
 check(id===EVM&&native.chain===chain&&Math.abs(native.height-Number(block.number))<=2&&native.idle_block_target_seconds===5,'Check ARQ network status.')
 const row=await read('/evm/blocks/'+Number(block.number))
 check(row.chain===chain&&block.hash==='0x'+row.root&&row.profile==='ARQ_CAT5_BLOCK_V1'&&new Set(row.seats).size>=3,'Block and native ARQ head disagree.')
 $('block').textContent='ARQ · #'+row.height
 return block
}
const destination=addr=>prefix+addr.slice(2).toLowerCase()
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
async function network(id,addr){
 if((await call('eth_chainId')).toLowerCase()!==id){
  try{await call('wallet_switchEthereumChain',[{chainId:id}])}
  catch(e){
   if(id!==EVM||e.code===4001)throw e
   await call('wallet_addEthereumChain',[{chainId:EVM,chainName:'ARQ EVM',nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},rpcUrls:[rpcUrl]}])
   if((await call('eth_chainId')).toLowerCase()!==id)await call('wallet_switchEthereumChain',[{chainId:id}])
  }
 }
 await pin(id,addr)
 if(id===EVM){
  const b=await head()
  check((await call('eth_getBlockByNumber',[b.number,false]))?.hash===b.hash,'Rabby is connected to a different ARQ endpoint.')
 }
}
const wait=async fn=>{
 for(let i=0;i<100;i++){
  const result=await fn()
  if(result)return result
  await new Promise(resolve=>setTimeout(resolve,2500))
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
 $('box').textContent='Lockbox · '+box
 $('destination').textContent=destination(addr)
 await head()
 const v=await refresh(addr)
 $('controls').hidden=false
 $('connect').hidden=true
 $('send').open=v>0n
 say('Check your address, then switch to ARQ EVM to verify the network.')
})
action('switch',async addr=>{
 await network(EVM,addr)
 const v=await refresh(addr)
 $('fund').open=!v
 say('Rabby and ARQ agree on the latest block. '+(v?'Ready to send.':'Fund your account from Robinhood.'))
})
async function submit(id,addr,tx,cap){
 await pin(id,addr)
 check(BigInt(tx.gas)*BigInt(tx.gasPrice)<=cap,'Gas exceeds the limit.')
 const nonce=await call('eth_getTransactionCount',[addr,'pending'])
 check(BigInt(nonce)===BigInt(await call('eth_getTransactionCount',[addr,'latest'])),'Pending transaction found. Wait before retrying.')
 await pin(id,addr)
 const hash=await call('eth_sendTransaction',[{...tx,from:addr,chainId:id,nonce}])
 check(/^0x[0-9a-f]{64}$/i.test(hash),'Check your wallet activity before retrying.')
 $('tx').textContent=hash
 return hash
}
action('deposit',async addr=>{
 await network(EVM,addr)
 check(await arq('eth_getCode',[addr,'latest'])==='0x','Use a directly controlled ARQ address.')
 check(await arq('arq_accountPolicy',[addr])==='standard','Use your protected wallet to fund this address.')
 const before=await refresh(addr)
 await network(RH,addr)
 const credit=await read('/evm/credits/status.json')
 check(Math.abs(Date.now()-credit.at)<120000,'Bridge credit service unavailable.')
 const readToken=async(method,args)=>BigInt(await call('eth_call',[{to:token,data:abi.encodeFunctionData(method,args)},'latest']))
 check(await call('eth_getCode',[addr,'latest'])==='0x','Smart wallet detected. Same-address funding is unavailable.')
 check(keccak256(await call('eth_getCode',[box,'latest']))===escrowHash,'Unexpected lockbox bytecode.')
 check(await readToken('allowance',[addr,box])>=10n**18n,'The lockbox needs an allowance of 1 GH0ST. No approval was sent.')
 check(await readToken('balanceOf',[addr])>=10n**18n,'Insufficient GH0ST on Robinhood.')
 const tx={to:box,value:'0x0',data:abi.encodeFunctionData('deposit',[10n**18n,destination(addr)])}
 const estimate=BigInt(await call('eth_estimateGas',[{from:addr,...tx}]))
 tx.gas=toQuantity((estimate*12n+9n)/10n)
 tx.gasPrice=toQuantity(BigInt(await call('eth_gasPrice'))*2n)
 say('Review 1 GH0ST and the full destination in Rabby. Maximum requested gas cost is '+formatEther(BigInt(tx.gas)*BigInt(tx.gasPrice))+' ETH.')
 const rh=await submit(RH,addr,tx,50000000000000n)
 $('deposit').hidden=true
 say('Waiting for Robinhood to include your deposit.')
 const receipt=async()=>{await pin(RH,addr);return call('eth_getTransactionReceipt',[rh])}
 const r=await wait(receipt)
 const id=verifyRH(r,{addr,arq:destination(addr).slice(2),n:'1000000000',rh})
 await wait(async()=>{
  await pin(RH,addr)
  const n=Number(await call('eth_blockNumber'))-Number(r.blockNumber)
  say('Robinhood deposit confirmed · '+Math.min(n,10)+' of 10 successor blocks')
  return n>=10
 })
 check((await receipt()).blockHash===r.blockHash,'Robinhood block changed. Check the deposit.')
 say('Waiting for ARQ validators to credit your deposit.')
 const c=await wait(()=>read('/evm/credits/'+id+'.json'))
 check(c.source.toLowerCase()===rh.toLowerCase()&&c.deposit_id===id&&c.recipient===destination(addr).slice(2)&&BigInt(c.units)===1000000000n,'Deposit credit mismatch.')
 const row=await wait(()=>read('/evm/blocks/'+Number(c.height)))
 check(row.chain===chain&&row.tx===c.tx&&row.action==='wgh0st-deposit'&&row.recipient===c.recipient&&row.proof_digest===c.proof&&BigInt(row.amount)===1000000000n&&row.success&&new Set(row.seats).size>=3,'ARQ receipt mismatch.')
 check(await refresh(addr)===before+10n**18n,'Check the updated balance before sending.')
 $('fund').open=false;$('send').open=true
 say('1 wGH0ST credited in ARQ block '+c.height+'. Review the recipient before sending.')
})
action('transfer',async addr=>{
 const to=getAddress($('to').value.trim())
 check(!/^0x0{38}/i.test(to)&&!/^0x41525101/i.test(to)&&to!==box&&to!==token,'Choose a regular EVM address.')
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
 check(row.chain===chain&&row.profile==='ARQ_CAT5_BLOCK_V1'&&new Set(row.seats).size>=3&&row.evm.transactionHash===hash&&r.transactionHash===hash&&r.blockHash==='0x'+row.root&&r.status==='0x1'&&getAddress(r.from)===addr&&getAddress(r.to)===to&&BigInt(row.evm.transaction.value)===value&&row.fee_asset==='wGH0ST'&&BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice)===21000n*fee,'Receipt mismatch. Check the transaction before retrying.')
 const after=await refresh(addr)
 say('Confirmed in ARQ block '+row.height+' with '+row.seats.length+' validator signatures. Gas paid · 0.000021 wGH0ST.'+(after===before-21000n*fee-(to===addr?0n:value)?' Balance verified.':' Check account activity for other changes.'))
})
head().then(()=>{$('connect').disabled=false}).catch(e=>say(e.message))
setInterval(()=>{if(!busy)head().then(()=>{$('connect').disabled=false;if(account)return refresh(account)}).catch(()=>{$('block').textContent='Reconnecting…'})},10000)
