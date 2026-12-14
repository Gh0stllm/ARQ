import {confirmApproval,locateMined,submitOnce} from './recover.mjs'
import {review} from './typed.mjs'
import {makeReturn,gas,totalFee,gateway} from './return.mjs'
import {sha3_256} from '@noble/hashes/sha3.js'
import {units,fmt,burnFee,verifyARQ,checkReceiptRoster,checkHead} from '../../bridge/web/route.js'
import {getBytes,toUtf8String,getAddress,keccak256,parseEther,formatEther,toQuantity,hexlify,toUtf8Bytes} from 'ethers'
import {box,token,abi,verifyRH,chain} from '../../bridge/web/route.js'
const $=id=>document.getElementById(id)
const say=msg=>$('status').textContent=msg
const EVM='0x41525101', RH='0x1237', fee=1000000000n
const rpcUrl='https://rpc.arq.fyi'
const escrowHash='0x9059cd0bc8341c3a98f47d26c255e539ae0a85f077ce9940a6b5e99c0aa3f237'
const prefix=hexlify(toUtf8Bytes('ARQ-EVM-0001'))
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
 const write=method==='arq_sendReturn'
 const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}
 const first=active
 for(const i of write?[first]:[first,1-first]){
  let r
  try{
   r=await read(paths[i],options,write?14000:3500)
   check(r?.id===1&&r.jsonrpc==='2.0'&&('result' in r||r.error),'Invalid RPC response.')
  }catch(e){
   if(write||i!==first)throw e
   continue
  }
  if(r.error?.message==='Head changed, retry'&&!write&&i===first)continue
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
 check(block.hash==='0x'+row.root&&row.height===Number(block.number),'Block and native ARQ head disagree.')
 // A service heartbeat alone can stay fresh during validator restarts.
 if(requireRecent)check(Number.isFinite(row.proposed_at_unix)&&Math.abs(Date.now()-row.proposed_at_unix*1000)<30000,
  'ARQ is waiting for a fresh block. No transaction requested.')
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
 $('return').hidden=policy!=='standard'
 available=BigInt(v)/fee-totalFee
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
 $('box').textContent='Lockbox · '+box
 $('destination').textContent=destination(addr)
 await head()
 const v=await refresh(addr)
 $('controls').hidden=false
 $('connect').hidden=true
 $('receiver').textContent=addr
 $('gateway').textContent='Gateway · '+gateway
 $('return').open=location.hash==='#return'
 $('fund').open=location.hash==='#fund'
 $('send').open=v>0n&&!$('return').open&&!$('fund').open
 say('Check your address before signing.')
 const saved=localStorage.getItem(returnKey(addr))
 if(saved&&/^0x[0-9a-f]{64}$/i.test(saved))await follow(addr,saved)
})
action('switch',async addr=>{
 await network(EVM,addr)
 const v=await refresh(addr)
 $('fund').open=!v
 say('Rabby and ARQ agree on the latest block. '+(v?'Ready to send.':'Fund your account from Robinhood.'))
})
async function submit(id,addr,tx,cap,expected){
 await pin(id,addr)
 check(BigInt(tx.gas)*BigInt(tx.gasPrice)<=cap,'Gas exceeds the limit.')
 const nonce=await call('eth_getTransactionCount',[addr,'pending'])
 if(expected!==undefined)check(BigInt(nonce)===expected,'Nonce changed. Check recent activity.')
 check(BigInt(nonce)===BigInt(await call('eth_getTransactionCount',[addr,'latest'])),'Pending transaction found. Wait before retrying.')
 await pin(id,addr)
 if(id===RH)check((await arq('arq_bridgeConfig')).bridgePaused===false,'Bridge maintenance. Check existing transfers in Activity.')
 await pin(id,addr)
 const request={...tx,from:addr,chainId:id,nonce}
 const send=()=>call('eth_sendTransaction',[request])
 const hash=id===RH ? await submitOnce(send,()=>locateMined(rh,request,token,box)) : await send()
 check(/^0x[0-9a-f]{64}$/i.test(hash),'Check your wallet activity before retrying.')
 $('tx').textContent=hash
 return hash
}
action('approve',addr=>fund(addr,true))
action('deposit',addr=>fund(addr,false))
const tripQuote=()=>{
 try{
  const amount=units($('fundAmount').value.trim())
  check(amount>totalFee,'Deposit more than '+fmt(totalFee)+' GH0ST to cover the fees.')
  $('roundQuote').textContent='Return '+fmt(amount-totalFee)+' GH0ST after '+fmt(totalFee)+' wGH0ST in fees. Robinhood gas is paid separately in ETH.'
  return amount
 }catch(e){$('roundQuote').textContent=e.message}
}
$('fundAmount').oninput=tripQuote
$('trip').ontoggle=tripQuote
action('round',async addr=>{
 const planned=tripQuote()
 if(!planned)return
 check(!localStorage.getItem(returnKey(addr)),'Check the previous return first.')
 const start=performance.now()
 const tick=()=>{$('elapsed').textContent=' · '+((performance.now()-start)/1000).toFixed(1)+' s'}
 const timer=setInterval(tick,100)
 $('elapsed').hidden=false
 $('fundAmount').readOnly=true
 try{
  const [cfg,relay,tip,id,contract,capacity]=await Promise.all([arq('arq_bridgeConfig'),
   read('/evm/payouts/status.json'),arq('eth_blockNumber'),rh('eth_chainId'),rh('eth_getCode',[box,'latest']),
   rh('eth_call',[{to:box,data:abi.encodeFunctionData('available',[])},'latest'])])
  check(cfg?.typedReturn&&!cfg.busy&&Math.abs(Date.now()-relay.at)<60000&&Math.abs(Number(tip)-relay.height)<10,'Wait for the return route to be ready.')
  check(id===RH&&keccak256(contract)===escrowHash&&BigInt(capacity)>=(planned-totalFee)*fee,'Check the Robinhood reserve.')
  await fund(addr,null,planned)
 }finally{clearInterval(timer);tick();$('fundAmount').readOnly=false}
})
async function fund(addr,approve,planned,justApproved=false){
 const amount=units($('fundAmount').value.trim())
 check(!planned||amount===planned,'Deposit amount changed.')
 const value=amount*fee
 check(value<2n**128n,'Amount exceeds the bridge limit.')
 const [,code,policy,before,credit]=await Promise.all([head(true),arq('eth_getCode',[addr,'latest']),
  arq('arq_accountPolicy',[addr]),refresh(addr),read('/evm/credits/status.json')])
 check(code==='0x','Use a directly controlled ARQ address.')
 check(policy==='standard','Use your protected wallet to fund this address.')
 await network(RH,addr)
 check(Math.abs(Date.now()-credit.at)<120000,'Bridge credit service unavailable.')
 const readToken=async(method,args)=>BigInt(await call('eth_call',[{to:token,data:abi.encodeFunctionData(method,args)},'latest']))
 const [senderCode,boxCode,allowance,balance]=await Promise.all([call('eth_getCode',[addr,'latest']),
  call('eth_getCode',[box,'latest']),readToken('allowance',[addr,box]),readToken('balanceOf',[addr])])
 check(senderCode==='0x','Smart wallet detected. Same-address funding is unavailable.')
 check(keccak256(boxCode)===escrowHash,'Unexpected lockbox bytecode.')
 check(balance>=value,'Insufficient GH0ST on Robinhood.')
 // This pinned lockbox can pull only from msg.sender in deposit(). The
 // new allowance replaces any smaller amount. Never add or approve infinity.
 if(justApproved)check(allowance===value,'Allowance changed after approval. Check Robinhood activity.')
 if(approve===null)approve=allowance<value
 if(approve)check(allowance<value,'Already approved. Review the deposit.')
 else check(allowance>=value,'Approve the exact amount before depositing.')
 const tx={to:approve?token:box,value:'0x0',data:approve?abi.encodeFunctionData('approve',[box,value]):abi.encodeFunctionData('deposit',[value,destination(addr)])}
 const estimate=BigInt(await call('eth_estimateGas',[{from:addr,...tx}]))
 tx.gas=toQuantity((estimate*12n+9n)/10n)
 tx.gasPrice=toQuantity(BigInt(await call('eth_gasPrice'))*2n)
 check(units($('fundAmount').value.trim())===amount,'Amount changed. Review again.')
 if(approve)check(await readToken('allowance',[addr,box])===allowance,'Allowance changed. Review again.')
 say((approve?'Replace the '+formatEther(allowance)+' GH0ST allowance. ':'')+'Review '+fmt(amount)+' GH0ST '+(approve?'approval':'deposit')+' in Rabby. Maximum gas cost is '+formatEther(BigInt(tx.gas)*BigInt(tx.gasPrice))+' ETH.')
 const rh=await submit(RH,addr,tx,approve?10000000000000n:40000000000000n)
 if(approve){
  say('Confirming the exact allowance on Robinhood…')
  const r=await wait(async()=>{await pin(RH,addr);return call('eth_getTransactionReceipt',[rh])})
  await confirmApproval(r,{hash:rh,owner:addr,token,box,amount:value,previous:allowance},async()=>{
   await pin(RH,addr)
   return readToken('allowance',[addr,box])
  })
  if(planned)return fund(addr,false,planned,true)
  say(fmt(amount)+' GH0ST approved. Review the deposit separately.')
  return
 }
 $('deposit').hidden=true;$('round').hidden=true
 say('Waiting for Robinhood to include your deposit.')
 const receipt=async()=>{await pin(RH,addr);return call('eth_getTransactionReceipt',[rh])}
 const r=await wait(receipt)
 const id=verifyRH(r,{addr,arq:destination(addr).slice(2),n:String(amount),rh})
 await wait(async()=>{
  await pin(RH,addr)
  const n=Number(await call('eth_blockNumber'))-Number(r.blockNumber)
  say('Robinhood deposit confirmed · '+Math.min(n,10)+' of 10 successor blocks')
  return n>=10
 })
 check((await receipt()).blockHash===r.blockHash,'Robinhood block changed. Check the deposit.')
 say('Waiting for ARQ validators to credit your deposit.')
 const c=await wait(()=>read('/evm/credits/'+id+'.json'))
 check(c.source.toLowerCase()===rh.toLowerCase()&&c.deposit_id===id&&c.recipient===destination(addr).slice(2)&&BigInt(c.units)===amount,'Deposit credit mismatch.')
 const row=await wait(()=>read('/evm/blocks/'+Number(c.height)))
 checkReceiptRoster(row)
 check(row.height===Number(c.height)&&row.chain===chain&&row.tx===c.tx&&row.action==='wgh0st-deposit'&&row.recipient===c.recipient&&row.proof_digest===c.proof&&BigInt(row.amount)===amount&&row.success,'ARQ receipt mismatch.')
 check(await refresh(addr)===before+value,'Check the updated balance before sending.')
 $('fund').open=false;$('send').open=!planned
 if(planned){
  $('return').open=true
  $('receive').value=fmt(planned-totalFee)
  check(quote()===planned-totalFee,'Review the new credit before returning.')
  return withdraw(addr)
 }
 say(fmt(amount)+' wGH0ST credited in ARQ block '+c.height+'. Review the recipient before sending.')
}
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
 checkReceiptRoster(row)
 check(row.height===Number(r.blockNumber)&&row.evm.transactionHash===hash&&r.transactionHash===hash&&r.blockHash==='0x'+row.root&&r.status==='0x1'&&getAddress(r.from)===addr&&getAddress(r.to)===to&&BigInt(row.evm.transaction.value)===value&&row.fee_asset==='wGH0ST'&&BigInt(r.gasUsed)*BigInt(r.effectiveGasPrice)===21000n*fee,'Receipt mismatch. Check the transaction before retrying.')
 const after=await refresh(addr)
 say('Confirmed in ARQ block '+row.height+' with '+row.seats.length+' validator signatures. Gas paid · 0.000021 wGH0ST.'+(after===before-21000n*fee-(to===addr?0n:value)?' Balance verified.':' Check account activity for other changes.'))
})
head().then(()=>{$('connect').disabled=false}).catch(e=>say(e.message))
setInterval(()=>{if(!busy)head().then(()=>{$('connect').disabled=false;if(account)return refresh(account)}).catch(()=>{$('block').textContent='Reconnecting…'})},10000)

let available=0n
const returnKey=addr=>'arq.return.v1.'+addr
const rh=async(method,params=[])=>{
 const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}
 for(let attempt=0;attempt<2;attempt++){
  try{
   const r=await read('/evm/rh',options,4500)
   check(r?.id===1&&r.jsonrpc==='2.0'&&!r.error&&'result' in r,'Robinhood RPC unavailable.')
   return r.result
  }catch(e){if(attempt)throw e;await new Promise(resolve=>setTimeout(resolve,300))}
 }
}
function quote(){
 try{
  const n=units($('receive').value.trim())
  check(n<=available,'Leave enough wGH0ST for both fees.')
  $('quote').textContent='Receive '+fmt(n)+' GH0ST · Total debit '+fmt(n+totalFee)+' wGH0ST'
  return n
 }catch(e){$('quote').textContent=e.message;return null}
}
$('receive').oninput=quote
action('max',async addr=>{
 await refresh(addr)
 check(available>0n,'Balance must cover both fees.')
 $('receive').value=fmt(available)
 quote()
})
function step(n,msg){
 $('track').hidden=false
 Array.from($('steps').children).forEach((item,i)=>item.className=i<n?'done':i===n?'active':'')
 say(msg)
}
async function follow(addr,hash,expected){
 check(/^0x[0-9a-f]{64}$/i.test(hash))
 $('tx').textContent=hash
 $('record').href='https://explorer.arq.fyi/#evm/'+hash
 step(0,'Waiting for the ARQ EVM receipt.')
 const r=await wait(()=>arq('eth_getTransactionReceipt',[hash]))
 const row=await wait(()=>read('/evm/blocks/'+Number(r.blockNumber)))
 const tx=row.evm?.transaction
 checkReceiptRoster(row)
 check(r.status==='0x1'&&r.transactionHash===hash&&r.blockHash==='0x'+row.root&&row.height===Number(r.blockNumber)&&
  tx?.hash===hash&&getAddress(tx.from)===addr&&getAddress(tx.to)===gateway&&
  BigInt(r.gasUsed)===gas&&BigInt(r.effectiveGasPrice)===fee,'Check the EVM receipt before retrying.')
 const data=toUtf8String(tx.input)
 check(data.startsWith('ARQ1')&&data.length===7248)
 const wire=Uint8Array.from(atob(data.slice(4)),c=>c.charCodeAt(0)).slice(1952)
 const burn=hexlify(sha3_256(wire)).slice(2)
 const n=BigInt(hexlify(wire.slice(155,171).reverse()))
 check(wire.length===3481&&getAddress(hexlify(wire.slice(135,155)))===addr&&
  BigInt(tx.value)===(n+burnFee)*fee&&(!expected||expected===burn),'Burn authorization mismatch.')
 const job={out:true,addr,n:String(n),arq:destination(addr).slice(2),tx:burn}
 step(1,'Authorization confirmed. Waiting for the native burn.')
 const native=await wait(()=>read('/evm/transactions/'+burn))
 verifyARQ(native,job)
 check(BigInt(native.fee)===burnFee&&Number(native.height)>Number(row.height))
 step(2,'Burn confirmed in ARQ block '+native.height+'. Waiting for the reserve payout.')
 const paid=await wait(()=>read('/evm/payouts/'+burn+'.json'))
 check(getAddress(paid.recipient)===addr&&String(paid.units)===job.n&&/^0x[0-9a-f]{64}$/i.test(paid.hash))
 job.paid=paid.hash
 check(await rh('eth_chainId')===RH)
 const receipt=await wait(()=>rh('eth_getTransactionReceipt',[job.paid]))
 verifyRH(receipt,job)
 check((await rh('eth_getBlockByNumber',[receipt.blockNumber,false]))?.hash===receipt.blockHash,'Robinhood block changed. Recheck the payout.')
 $('payout').textContent='Robinhood · '+job.paid
 step(3,fmt(n)+' GH0ST delivered to '+addr+' in Robinhood block '+Number(receipt.blockNumber)+'.')
 if(localStorage.getItem(returnKey(addr))===hash)localStorage.removeItem(returnKey(addr))
 $('resume').hidden=true
 await refresh(addr)
}
action('resume',addr=>follow(addr,$('tx').textContent))
action('withdraw',withdraw)
async function withdraw(addr){
 const n=quote()
 if(!n)return
 check(!localStorage.getItem(returnKey(addr)),'Check the previous return before signing again.')
 say('Checking the EVM account, relayer and Robinhood reserve…')
 await network(EVM,addr,true)
 const [config,balance,code,id,rhCode,contract,capacity,relay,nonce,tip]=await Promise.all([
  arq('arq_bridgeConfig'),refresh(addr),arq('eth_getCode',[addr,'latest']),
  rh('eth_chainId'),rh('eth_getCode',[addr,'latest']),rh('eth_getCode',[box,'latest']),
  rh('eth_call',[{to:box,data:abi.encodeFunctionData('available',[])},'latest']),
  read('/evm/payouts/status.json'),arq('eth_getTransactionCount',[addr,'pending']),arq('eth_blockNumber')
 ])
 check(config?.bridgePaused===false&&config.returnV1&&config.typedReturn&&!config.busy,'Return route busy. Try again after the next block.')
 check(id===RH&&code==='0x'&&rhCode==='0x'&&!$('return').hidden,'Only standard same-address accounts can return through Rabby.')
 check(keccak256(contract)===escrowHash&&BigInt(capacity)>=n*fee,'Check the Robinhood reserve.')
 check(Math.abs(Date.now()-relay.at)<60000&&Math.abs(Number(tip)-relay.height)<10,'Reserve relayer is behind.')
 check(balance>=(n+totalFee)*fee,'Insufficient balance.')
 const intent=makeReturn(addr,BigInt(nonce),n)
 check(BigInt(await arq('eth_estimateGas',[{...intent.tx,from:addr}]))===gas,'Gas estimate changed.')
 check(quote()===n,'Amount changed. Review again.')
 const end=BigInt(tip)+36n
 const message=review(intent,addr,n,BigInt(nonce),end)
 await pin(EVM,addr)
 say('Sign this return only if Rabby shows '+fmt(n)+' GH0ST to '+addr+' and a total debit of '+fmt(n+totalFee)+' wGH0ST.')
 check((await arq('arq_bridgeConfig')).bridgePaused===false,'Bridge maintenance.')
 await pin(EVM,addr)
 const signature=await call('eth_signTypedData_v4',[addr,JSON.stringify(message.request)])
 const raw=message.encode(signature)
 await pin(EVM,addr)
 const [current,next]=await Promise.all([head(true),arq('eth_getTransactionCount',[addr,'pending'])])
 check(BigInt(current.number)<end&&next===nonce&&quote()===n&&!localStorage.getItem(returnKey(addr)),'Review expired or account changed. Check activity.')
 const hash=keccak256(raw)
 // Save only the public hash before sending. A timeout must never cause another debit.
 localStorage.setItem(returnKey(addr),hash)
 $('tx').textContent=hash
 let submitted
 try{submitted=await arq('arq_sendReturn',[raw])}
 catch(e){
  if(e.message.startsWith('ARQ preflight: ')){
   localStorage.removeItem(returnKey(addr));throw e
  }
  say('Submission uncertain. Checking the signed hash without resending.')
 }
 check(submitted===undefined||submitted===hash,'Receipt hash mismatch. Check return status.')
 await follow(addr,hash,intent.burn)
}
