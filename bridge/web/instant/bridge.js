import {exclusive,expiredUnused} from './session.mjs'
import {getAddress,toQuantity} from 'ethers'
import {instantBox as box,instantVerifier as verifier,instantRoster,chain,check,checkHead,verifyARQ,verifyRH,checkDeposit,evmAlias,abi,token,operator,scale,units,fmt,verifyBinding} from '../route.js'
import {makeReturn,totalFee} from '../../../evm/wallet/return.mjs'
import {review} from '../../../evm/wallet/typed.mjs'
const release={first:79125,epoch:'a7511138cc2c2fd969408546a3271d9d5928961f42bc75b0433dd17f7c0fdf15',roster:instantRoster,generation:2}
const $=id=>document.getElementById(id),say=s=>$('status').textContent=s,sleep=t=>new Promise(r=>setTimeout(r,t))
const one=1000000000n,ETH=one*one,arq='0x41525101',rh='0x1237'
let wallet,addr,out=false,busy=false,seq=0
const wallets=new Set()
window.addEventListener('eip6963:announceProvider',e=>wallets.add(e.detail.provider))
window.dispatchEvent(new Event('eip6963:requestProvider'))
const request=(method,params=[])=>wallet.request({method,params})
async function read(path,config={}){
 const r=await fetch(path,{...config,cache:'no-store',signal:AbortSignal.timeout(28000)})
 if(r.status===404)return null
 check(r.ok,'Network busy. Check activity before retrying.')
 return r.json()
}
async function rpc(network,method,params=[]){
 const id=++seq
 const r=await read(network===rh?'https://rpc.mainnet.chain.robinhood.com':'https://rpc.arq.fyi',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,jsonrpc:'2.0',method,params})})
 check(r?.id===id&&!r.error&&'result' in r,r?.error?.message||'RPC unavailable')
 return r.result
}
const eth=(method,params)=>rpc(rh,method,params),native=(method,params)=>rpc(arq,method,params)
const call=async(to,k,...args)=>BigInt(await eth('eth_call',[{to,data:abi.encodeFunctionData(k,args)},'latest']))
async function head(){
 const s=await read('/v1/status')
 check(s?.chain===chain&&s.idle_block_target_seconds===5)
 const b=await read('/v1/blocks/'+s.height)
 checkHead(b,release)
 check(Math.abs(Date.now()-b.proposed_at_unix*1000)<30000,'Waiting for a fresh certificate.')
 $('head').textContent='ARQ · #'+b.height+' ↗'
 $('cert').textContent=b.seats.length+' of 12 signed · Category 5'
 $('lights').replaceChildren(...Array.from({length:12},(_,i)=>{const v=document.createElement('i');v.title='V'+i;v.className=b.seats.includes(i)?'on':'';return v}))
 return s
}
async function guard(n){
 const [s,config,policy,evm,network,code,arqCode,amount,nonce,phase]=await Promise.all([head(),native('arq_bridgeConfig'),native('arq_accountPolicy',[addr]),native('eth_chainId'),eth('eth_chainId'),eth('eth_getCode',[addr,'latest']),native('eth_getCode',[addr,'latest']),balance(),native('eth_getTransactionCount',[addr,'latest']),Promise.all(['inbound','credits','payouts'].map(p=>read('/bridge/instant/'+p+'/status.json')))])
 check(s.bridge_paused===false&&config.bridgePaused===false&&config.typedReturn&&!config.busy,'Bridge paused or processing a return. Try again shortly.')
 check(policy==='standard'&&code==='0x'&&arqCode==='0x','Use a standard EVM account you control on both networks.')
 check(evm===arq&&network===rh&&amount>=n,'Check the network and balance.')
 check(phase.every(p=>p?.active&&getAddress(p.escrow)===box&&Math.abs(Date.now()-p.at)<30000),'Checking the relayer. No signature requested.')
 const p=phase[2]
 check(p.signers>=8&&p.generation==='2'&&getAddress(p.operator)===getAddress(operator)&&Math.abs(s.height-p.height)<6)
 const [paused,v,reserve,used,cap,single,day,generation,first,epoch]=await Promise.all([...['paused','verifier','reserve','usedToday','capacity','singleLimit','dayLimit','generation'].map(k=>call(box,k)),call(verifier,'first'),call(verifier,'epoch')])
 verifyBinding(release,first,epoch,generation)
 check(!paused&&v===BigInt(verifier)&&cap===8000000n*ETH&&single===10000n*ETH&&day===100000n*ETH)
 check(out?reserve>=(n-totalFee)*scale:reserve+n*scale<=cap,'Escrow capacity unavailable.')
 if(out){
  check((n-totalFee)*scale<=single&&used+(n-totalFee)*scale<=day,'Rolling withdrawal capacity reached. Wait before bridging.')
 }else{
  const [limit,deposits]=await Promise.all([call(box,'walletDayLimit'),call(box,'depositedToday',addr)])
  check(limit===100000n*ETH&&deposits<=limit)
  check(deposits+n*scale<=limit,'You can deposit '+fmt((limit-deposits)/scale)+' more GH0ST in this rolling 24-hour window.')
 }
 return {nonce:BigInt(nonce),height:s.height}
}
async function pin(network){
 check(getAddress((await request('eth_accounts'))[0])===addr&&BigInt(await request('eth_chainId'))===BigInt(network),'Account or network changed. Reconnect.')
}
async function switchTo(id){
 if(BigInt(await request('eth_chainId'))!==BigInt(id)){
  try{await request('wallet_switchEthereumChain',[{chainId:id}])}
  catch(err){
   if(id!==arq||err.code===4001)throw err
   await request('wallet_addEthereumChain',[{chainId:arq,chainName:'ARQ EVM',nativeCurrency:{name:'Wrapped GH0ST',symbol:'wGH0ST',decimals:18},rpcUrls:['https://rpc.arq.fyi']}])
   await request('wallet_switchEthereumChain',[{chainId:id}])
  }
 }
 await pin(id)
}
async function balance(){
 const amount=out?BigInt(await native('eth_getBalance',[addr,'latest'])):await call(token,'balanceOf',addr)
 $('balance').textContent='Available · '+fmt(amount/scale)+(out?' wGH0ST':' GH0ST')
 return amount/scale
}
const key=()=> 'arq79125.'+box+'.'+addr
function remember(job){localStorage.setItem(key(),JSON.stringify(job))}
function showHash(hash){
 check(/^0x[0-9a-f]{64}$/i.test(hash))
 $('receipt').href='https://robinhoodchain.blockscout.com/tx/'+hash
 $('receipt').hidden=false
}
async function waitFor(fn){
 for(let i=0;i<75;i++){
  const x=await fn()
  if(x)return x
  await sleep(1800)
 }
 throw Error('Still waiting. Resume tracking here without sending again.')
}
async function receipt(hash){
 showHash(hash)
 const r=await waitFor(()=>eth('eth_getTransactionReceipt',[hash]))
 check(r.transactionHash===hash&&Number(r.status)===1,'Transaction failed. Check the receipt.')
 check((await eth('eth_getBlockByNumber',[r.blockNumber,false])).hash===r.blockHash)
 return r
}
const step=(n,s)=>{$('progress').hidden=false;$('progress').value=n;say(s)}
async function send(to,data,limit){
 const tx={from:addr,to,data,value:'0x0'}
 const gas=BigInt(await eth('eth_estimateGas',[tx]))*125n/100n
 const price=BigInt(await eth('eth_gasPrice'))*12n/10n
 check(gas*price<=limit,'Gas quote changed. Try again later.')
 await pin(rh)
 return request('eth_sendTransaction',[{...tx,chainId:rh,gas:toQuantity(gas),gasPrice:toQuantity(price)}])
}
async function track(j){
 if(j.done){
  check(j.addr===addr&&j.escrow===box)
  localStorage.removeItem(key())
  $('amount').value=''
  $('receipt').hidden=$('progress').hidden=true
  say('Enter a new amount and check the direction.')
  return
 }
 check(j.addr===addr&&j.arq===evmAlias(addr)&&j.escrow===box)
 if(j.out){
  if(Number.isSafeInteger(j.end)){
   const s=await head()
   if(s.height>=j.end){
    const observed=BigInt(await native('eth_blockNumber'))
    const nonce=BigInt(await native('eth_getTransactionCount',[addr,'latest']))
    const config=await native('arq_bridgeConfig')
    if(expiredUnused(j,s.height,observed,nonce,config.busy)&&!(await read('/v1/transactions/'+j.tx))){
     localStorage.removeItem(key())
     $('amount').value=''
     say('Return expired unused. No new request was sent. Check your balance before starting again.')
     return
    }
   }
  }
  step(2,'Waiting for the ARQ burn certificate…')
  verifyARQ(await waitFor(()=>read('/v1/transactions/'+j.tx)),j,false,release)
  step(3,'Burn verified. Waiting for eight bridge signatures and the GH0ST payout…')
  const paid=await waitFor(()=>read('/bridge/instant/payouts/'+j.tx+'.json'))
  check(paid.burn===j.tx&&getAddress(paid.escrow)===box&&getAddress(paid.recipient)===addr&&paid.units===j.n)
  j.paid=paid.hash
  verifyRH(await receipt(j.paid),j)
 }else{
  step(2,'Checking the Robinhood deposit…')
  const id=verifyRH(await receipt(j.rh),j)
  step(3,'Waiting for ten Robinhood blocks and the ARQ credit…')
  const c=await waitFor(()=>read('/bridge/instant/credits/'+id+'.json'))
  check(c.deposit_id===id&&c.source===j.rh&&getAddress(c.escrow)===box&&c.units===j.n&&c.recipient===j.arq)
  j.tx=c.tx;j.proof=c.proof
  verifyARQ(await waitFor(()=>read('/v1/transactions/'+j.tx)),j,false,release)
 }
 remember({...j,done:true})
 $('amount').value=''
 step(4,'Confirmed · '+fmt(BigInt(j.n))+(j.out?' GH0ST on Robinhood':' wGH0ST on ARQ')+' · '+((Date.now()-j.start)/1000).toFixed(1)+'s')
 await balance()
}
async function act(){
 if(!addr){
  wallet=[...wallets].find(w=>w.isRabby)||window.ethereum||[...wallets][0]
  check(wallet,'Open this page with a browser wallet.')
  addr=getAddress((await request('eth_requestAccounts'))[0])
  $('owner').textContent=addr.slice(0,8)+'…'+addr.slice(-6)
  $('address').textContent='Robinhood and ARQ EVM · '+addr+' · ARQ alias · 0x'+evmAlias(addr)
  wallet.on?.('accountsChanged',()=>location.reload())
  await balance()
  say('Review the account, amount and fees before signing.')
  return
 }
 const saved=localStorage.getItem(key())
 if(saved)return track(JSON.parse(saved))
 const n=units($('amount').value)
 check(n>totalFee&&n<=(out?10000n*one+totalFee:100000n*one),'Enter more than 0.000142949 and up to '+(out?'10,000.000142949':'100,000')+'.')
 const j={start:Date.now(),addr,arq:evmAlias(addr),escrow:box,evm:true,out,n:String(out?n-totalFee:n)}
 step(1,'Checking account, validator quorum and escrow…')
 await switchTo(out?arq:rh)
 const snapshot=await guard(n)
 if(out){
  const intent=makeReturn(addr,snapshot.nonce,n-totalFee,release)
  j.nonce=String(snapshot.nonce)
  j.end=snapshot.height+50
  const quote=review(intent,addr,n-totalFee,snapshot.nonce,BigInt(j.end))
  j.tx=intent.burn
  await pin(arq)
  const sig=await request('eth_signTypedData_v4',[addr,JSON.stringify(quote.request)])
  const wire=quote.encode(sig)
  await pin(arq)
  remember(j)
  step(2,'Sending the signed return to ARQ…')
  try{await native('arq_sendReturn',[wire])}
  catch(e){throw Error((e.message||'Submission uncertain')+' · Use Resume tracking. Do not sign again.')}
 }else{
  let allowance=await call(token,'allowance',addr,box)
  if(allowance===0n){
   step(1,'Approve the exact GH0ST amount in your wallet.')
   const payload=abi.encodeFunctionData('approve',[box,n*scale])
   const h=await send(token,payload,5000000000000n)
   const r=await receipt(h)
   check(getAddress(r.to)===token&&getAddress(r.from)===addr)
   allowance=await call(token,'allowance',addr,box)
   await guard(n)
  }
  check(allowance===n*scale,'The existing allowance differs. Review it before continuing.')
  const data=abi.encodeFunctionData('deposit',[n*scale,'0x'+j.arq])
  checkDeposit({to:box,data},j)
  step(1,'Confirm the deposit to your exact ARQ alias in your wallet.')
  j.rh=await send(box,data,16000000000000n)
  remember(j)
 }
 await track(j)
}
function render(){
 $('from').textContent=out?'ARQ EVM':'Robinhood'
 $('to').textContent=out?'Robinhood':'ARQ EVM'
 $('label').textContent=out?'Spend wGH0ST including fees':'Send GH0ST'
 $('fee').textContent=out?'0.000142949 wGH0ST':'Robinhood ETH'
 const current=addr&&localStorage.getItem(key())
 const resume=current&&JSON.parse(current)
 const done=resume?.done===true
 $('go').textContent=!addr?'Connect wallet':done?'Start a new transfer':resume?'Resume tracking':out?'Review return':'Review deposit'
 $('flip').disabled=busy||!!resume
 $('go').disabled=busy
 $('amount').disabled=busy||!!resume
 try{
  const n=units($('amount').value)-(out?totalFee:0n)
  $('receive').textContent=n>0?fmt(n)+(out?' GH0ST':' wGH0ST'):'—'
 }catch{$('receive').textContent='—'}
}
$('go').onclick=async()=>{if(busy)return;busy=true;render();try{if(!addr)await act();else await exclusive(navigator.locks,key(),act)}catch(e){say(e.message||'Check wallet activity before retrying.')}finally{busy=false;render()}}
window.addEventListener('storage',e=>{
 if(addr&&e.key===key()){
  $('amount').value=''
  if(!busy)say('Activity changed in another tab. Check the latest receipt before starting a new transfer.')
  render()
 }
})
$('amount').oninput=render
$('flip').onclick=()=>{out=!out;render();$('receipt').hidden=$('progress').hidden=true;say('Check the direction before signing.');if(addr)balance().catch(e=>say(e.message))}
function tick(){head().catch(()=>{$('cert').textContent='Checking ARQ connectivity…'})}
tick();setInterval(tick,8000)
const ctx=document.querySelector('canvas').getContext('2d')
function draw(t){
 ctx.clearRect(0,0,840,416)
 for(let i=0;i<88;i++)for(let j=0;j<22;j++){
  const u=i/87,v=(j-10.5)/10.5,phase=t*.001*(out?-1:1)
  const z=4*Math.PI*u-phase+v*1.8,y=206+90*Math.sin(z*.54)*Math.sin(Math.PI*u)+v*(43+78*Math.cos(z)) 
  const intensity=Math.pow(Math.max(0,Math.cos(6*u-phase*2)),8)
  ctx.fillStyle='rgba(247,194,134,'+(.4+.52*intensity)+')'
  ctx.beginPath();ctx.arc(22+u*794,y,1.85+2.1*intensity,0,Math.PI*2);ctx.fill()
 }
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)requestAnimationFrame(draw)
}
draw(0)
