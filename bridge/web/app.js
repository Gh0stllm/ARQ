import {getAddress} from 'ethers'
import {routeContext,cutover,historyFor,depositRoute,verifyBinding,validateNewJob,checkHead,chain,box as legacyBox,instantBox,instantVerifier,routeAccount,escrowFor,token,operator,scale,registration,burnFee,abi,check,fmt,units,valid,wallet,verifyRH,verifyARQ,checkWire,checkDeposit} from './route.js'
import {setRoute,showStep,setTip,leaveTransfer,openGuide} from './wave.js'
import {available,request,withdraw} from './connect.js'
const $=id=>document.getElementById(id)
const say=(id,t)=>$(id).textContent=t
const short=s=>s.slice(0,6)+'…'+s.slice(-4)
const arq=()=>$('arq').value.trim().toLowerCase().replace(/^0x/,'')
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const nonceId=()=>crypto.randomUUID()
const {instant,box,base}=routeContext(depositRoute())
function openRoute(status){
 check(status.bridge_paused===false,'Bridge maintenance. You can still track existing transfers.')
}
let depositRoom=0n
let out=false, provider, addr, isContract, current, balance, account, capacity, ready=false, epoch=0, busy=false
function add(parent,tag,txt,fn){
 const el=document.createElement(tag)
 el.textContent=txt
 if(fn)el.onclick=fn
 $(parent).append(el)
 return el
}
function dialog(title){
 say('title',title);say('content','')
 $('modal').showModal()
}
$('close').onclick=()=>$('modal').close()
function link(parent,title,href){
 const a=add(parent,'a',title)
 a.href=href;a.rel='noopener';a.target='_blank'
}
function records(){
 return [legacyBox,instantBox].flatMap(b=>historyFor(localStorage,b)).sort((a,b)=>b.time-a.time)
}
function persist(j){
 const route=escrowFor(j)
 const all=historyFor(localStorage,route).filter(r=>r.id!==j.id)
 localStorage.setItem(routeContext(route).storeKey,JSON.stringify([j,...all].slice(0,100)))
}
$('history').onclick=()=>{
 dialog('Bridge activity')
 add('content','p','Saved on this browser. Select a transfer to check receipts or continue.')
 for(const j of records()){
   add('content','button',fmt(j.n)+(j.out?' ARQ → Robinhood':' Robinhood → ARQ')+' · '+(j.done?'Delivered':'Review')+' · '+new Date(j.time).toLocaleString(),()=>{
     $('modal').close();run(j)
   })
 }
}
$('how').onclick=()=>{
 dialog('How it works')
 add('content','strong','Robinhood → ARQ')
 add('content','p','Enter an ARQ address you control. Approve the exact amount and deposit GH0ST. Smart wallets can combine both calls when supported. The wallet pays Robinhood gas in ETH.')
 add('content','p','The bridge checks ten more Robinhood blocks with two RPC providers, then verifies the deposit proof. This is an early confirmation policy. A later reorganization is possible. The escrow holds GH0ST backing each wGH0ST on ARQ.')
 add('content','strong','ARQ → Robinhood')
 add('content','p','Connect GH0ST Wallet or a wallet that supports ARQ signing. Verify the Robinhood recipient and confirm in your wallet. The first withdrawal includes registration if needed. Fees are paid in wGH0ST.')
 add('content','p',instant?'Eight of twelve bridge keys authorize each transfer. Robinhood trusts those signatures. Up to 1 GH0ST per withdrawal and 2 per rolling day. The burn is irreversible and delivery can be delayed.':'Once ARQ confirms the burn, the operator checks the Category 5 certificate and advances GH0ST to the exact connected wallet. No scheduled holding period. Availability depends on the reserve, operator gas and both networks. A burn is irreversible and payout can be delayed.')
 add('content','p','Available for fast payouts · '+(ready?fmt(capacity)+' GH0ST':'Checking'))
 add('content','p','Saved transfers stay with the contract that received the deposit. You can track them in Bridge activity.')
 link('content','View the Robinhood escrow ↗','https://robinhoodchain.blockscout.com/address/'+box)
}
async function get(url,optional=false){
 const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)})
 if(optional&&r.status===404)return null
 check(r.ok,'Bridge data is temporarily unavailable.')
 return r.json()
}
let rpcId=0
async function rpc(method,params=[]){
 const r=await fetch('/rh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++rpcId,method,params}),signal:AbortSignal.timeout(15000)})
 check(r.ok,'Robinhood data is temporarily unavailable.')
 const data=await r.json()
 check(!data.error&&'result' in data,'Could not check Robinhood. Try again shortly.')
 return data.result
}
const read=async(to,name,args=[])=>BigInt(await rpc('eth_call',[{to,data:abi.encodeFunctionData(name,args)},'latest']))
const call=(method,params=[])=>provider.request({method,params})
let recentHealth
function health(fresh=false){
 const now=Date.now()
 if(!fresh&&recentHealth&&now-recentHealth.at<4500)return recentHealth.value
 const value=checkRoute().catch(e=>{recentHealth=null;throw e})
 recentHealth={at:now,value}
 return value
}
async function instantRoom(){
 const [paused,verifier,reserve,paid,cap,single,daily,generation]=await Promise.all(
  ['paused','verifier','reserve','usedToday','capacity','singleLimit','dayLimit','generation'].map(n=>read(box,n)))
 const [first,epoch]=await Promise.all(['first','epoch'].map(n=>read(instantVerifier,n)))
 verifyBinding(cutover,first,epoch,generation)
 const one=10n**18n
 check(!paused&&verifier===BigInt(instantVerifier)&&generation>=2n&&cap===10n*one&&single===one&&daily===2n*one&&reserve<=cap&&paid<=daily,'Instant route unavailable.')
 return {available:[single,reserve,daily-paid].reduce((a,b)=>a<b?a:b),room:(cap-reserve)/scale,generation}
}
async function checkRoute(){
 const [st,incoming,credit,payout,network,liquidity,gas,price,head]=await Promise.all([
  get('/v1/status'),...['inbound','credits','payouts'].map(p=>get(base+p+'/status.json')),
  rpc('eth_chainId'),instant?instantRoom():read(box,'available'),rpc('eth_getBalance',[operator,'latest']),rpc('eth_gasPrice'),rpc('eth_blockNumber')
 ])
 openRoute(st)
 const available=instant?liquidity.available:liquidity
 if(instant){
  check([incoming,credit,payout].every(r=>r.active===true&&getAddress(r.escrow)===box)&&BigInt(payout.generation)===liquidity.generation&&payout.signers>=8&&getAddress(payout.operator)===getAddress(operator),'Instant workers not ready.')
  depositRoom=liquidity.room
 }
 check(st.chain===chain&&Number(network)===4663&&st.height>=st.category5_from_height&&
   [incoming,credit,payout].every(r=>Math.abs(Date.now()-r.at)<90000)&&
   Math.abs(st.height-payout.height)<15&&Math.abs(Number(head)-incoming.height)<350&&BigInt(gas)>BigInt(price)*300000n&&(available>0n||instant&&depositRoom>0n),
   'Route paused. Waiting for the relayer, liquidity or network.')
 const block=await get('/v1/blocks/'+st.height)
 checkHead(block)
 check(block.height===st.height&&Math.abs(Date.now()-block.proposed_at_unix*1000)<90000,'Waiting for a fresh ARQ block.')
 setTip(st.height)
 return available/scale
}
async function refresh(){
 try{capacity=await health();ready=true}catch(e){ready=false;setTip(null);console.warn(e.message)}
 $('live').classList.toggle('ready',ready)
 say('live',instant?(ready?'Instant escrow online':'Instant escrow paused'):(ready?'Fast route online':'Route paused'))
 display()
}
async function getAccount(id){
 check(valid(id),'Enter a 64-character ARQ address.')
 const a=routeAccount(await get('/v1/accounts/'+id),box)
 check(a.address===id&&a.chain===chain&&getAddress('0x'+a.wrapped_escrow)===box,'ARQ account or route mismatch.')
 return a
}
async function balances(){
 const e=++epoch
 balance=account=undefined;display()
 try{
  if(out&&valid(arq())){
   const a=await getAccount(arq())
   if(epoch!==e)return
   account=a;balance=BigInt(a.wrapped_balance)
  }else if(!out&&addr){
   const b=await read(token,'balanceOf',[addr])
   if(epoch!==e)return
   balance=b/scale
  }
 }catch(e){say('notice',e.message)}
 display()
}
const costs=a=>burnFee+(a?.registered?0n:registration)
function display(){
 say('connect',addr?short(addr):'Connect wallet')
 say('balance',balance===undefined?'Balance —':'Balance '+fmt(balance))
 $('max').disabled=!balance
 $('walletLine').hidden=!addr
 if(addr)say('walletLine',(out?'Receive at ':'From ')+(isContract?'smart wallet ':'wallet ')+addr)
 say('fee',out?account?fmt(costs(account))+' wGH0ST'+(account.registered?'':' incl. registration'):'wGH0ST on ARQ':'ETH on Robinhood')
 say('submit',!addr?'Connect wallet':ready?(out?'Bridge to Robinhood':'Review deposit'):'Check route')
 $('submit').disabled=busy
 say('output',$('amount').value||'0.00')
 $('output').classList.toggle('zero',!$('amount').value)
}
function direction(){
 setRoute(out)
 const rh='<b>R</b>Robinhood',native='<img src="/assets/arq-icon.png" alt="">ARQ'
 $('from').innerHTML=out?native:rh;$('to').innerHTML=out?rh:native
 say('token',out?'wGH0ST':'GH0ST');say('outToken',out?'GH0ST':'wGH0ST')
 say('addressLabel',out?'ARQ sender':'ARQ recipient')
 say('rate',out?'1 wGH0ST = 1 GH0ST':'1 GH0ST = 1 wGH0ST')
 say('notice','');balances()
}
$('reverse').onclick=()=>{
 out=!out;direction()
 if(!document.body.classList.contains('paused'))document.querySelectorAll('.panel').forEach(el=>el.animate([{opacity:.35,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:350}))
}
$('max').onclick=()=>{
 let n=balance
 if(out){n-=costs(account);if(n>capacity)n=capacity}
 $('amount').value=n>0n?fmt(n):'';display()
}
$('amount').oninput=()=>{say('notice','');display()}
$('arq').oninput=()=>{say('notice','');if(out)balances();else epoch++}
function install(){
 dialog('Connect an ARQ wallet')
 add('content','p','For native withdrawals use GH0ST Wallet 0.9.1 for Chrome. Verify the backup, choose the sending account and reload this tab.')
 link('content','Get GH0ST Wallet ↗','https://wallet.arq.fyi/download/')
 add('content','p','Check the full Robinhood recipient and burn amount inside the extension. Never enter your wallet password on a website.')
 add('content','p','Other wallets can connect if they support native ARQ withdrawal requests. A Robinhood wallet alone cannot sign an ARQ burn.')
}
$('signer').onclick=async()=>{
 if(!available())return install()
 $('signer').disabled=true
 try{
  const r=await request('arq_connect')
  $('arq').value=r.address;say('notice','');balances()
 }catch(e){say('notice',errorText(e))}
 finally{$('signer').disabled=false}
}
const providers=new Map()
window.addEventListener('eip6963:announceProvider',e=>{
 const p=e.detail?.provider
 if(p?.request)providers.set(p,String(e.detail.info.name).slice(0,50))
})
window.dispatchEvent(new Event('eip6963:requestProvider'))
function disconnect(){
 for(const name of ['accountsChanged','chainChanged','disconnect'])provider?.removeListener?.(name,disconnect)
 addr=provider=undefined;balances()
 say(current?'message':'notice','Wallet changed or disconnected. Reconnect and review before signing.')
}
async function pin(j){
 check(provider&&addr===j.addr,'Connect the original receiving wallet first.')
 const p=provider
 const [list,network]=await Promise.all([call('eth_accounts'),call('eth_chainId')])
 check(p===provider&&list.length&&wallet(list[0])===j.addr&&Number(network)===4663,'Wallet or network changed. Reconnect to Robinhood.')
}
async function connect(p){
 $('modal').close()
 try{
  const request=(method,params=[])=>p.request({method,params})
  await request('eth_requestAccounts')
  if(Number(await request('eth_chainId'))!==4663){
   try{await request('wallet_switchEthereumChain',[{chainId:'0x1237'}])}
   catch(e){
    if(e.code!==4902)throw e
    await request('wallet_addEthereumChain',[{chainId:'0x1237',chainName:'Robinhood Chain',rpcUrls:['https://rpc.mainnet.chain.robinhood.com'],nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},blockExplorerUrls:['https://robinhoodchain.blockscout.com']}])
   }
  }
  check(Number(await request('eth_chainId'))===4663,'Switch to Robinhood Chain in the wallet.')
  const a=wallet((await request('eth_accounts'))[0])
  const code=await rpc('eth_getCode',[a,'latest'])
  if(provider)disconnect()
  provider=p;addr=a;isContract=code!=='0x'
  for(const name of ['accountsChanged','chainChanged','disconnect'])p.on?.(name,disconnect)
  say('notice','');balances()
  if(current)run(current)
 }catch(e){say(current?'message':'notice',errorText(e))}
}
function choose(){
 dialog(addr?'Connected wallet':'Choose a wallet')
 if(addr){
   add('content','p',(isContract?'Smart wallet · ':'Robinhood · ')+addr)
   add('content','button','Disconnect',()=>{$('modal').close();disconnect()})
   return
 }
 for(const p of window.ethereum?.providers||[window.ethereum])if(p?.request&&!providers.has(p))providers.set(p,'Browser wallet')
 if(!providers.size)add('content','p','Open this page in a wallet browser or install a browser wallet that supports Robinhood Chain.')
 for(const [p,name] of providers)add('content','button',name,()=>connect(p))
}
$('connect').onclick=choose
function errorText(e){return e.code===4001?'Request declined. No automatic retry.':String(e.message||e).slice(0,230)}
async function preflight(j,fresh=false){
 check(validateNewJob(j)===box,'This transfer belongs to the original escrow. Check the original receipt before proceeding.')
 const [cap,a]=await Promise.all([health(fresh||instant),getAccount(j.arq),pin(j)])
 const n=BigInt(j.n)
 if(j.out){
  check(n<=cap,'Amount exceeds the available fast reserve of '+fmt(cap)+' GH0ST.')
  check(a.version==='0','This account requires an updated signer.')
  const b=BigInt(a.wrapped_balance)-(a.registered?0n:registration)
  check(b>=70000n&&b>=n+burnFee,'Keep enough wGH0ST for fees and a minimum balance of 0.00007 before signing the burn.')
 }else{
  if(instant)check(n<=depositRoom,'Instant escrow capacity exceeded.')
  check(await read(token,'balanceOf',[j.addr])>=n*scale,'Insufficient GH0ST on Robinhood.')
  check(BigInt(a.wrapped_balance)+n>=70000n+(a.registered?0n:registration),'Send enough to cover the minimum ARQ gas balance and registration.')
 }
 return a
}
function explainAddress(parent,j){
 if(j.out||!valid(j.arq))return
 const selected=providers.get(provider)||''
 const details=add(parent,'details','')
 details.className='addressCheck'
 details.open=/rabby/i.test(selected)
 const summary=document.createElement('summary')
 summary.textContent='Verify all 32 bytes in your wallet'
 const body=document.createElement('p')
 body.textContent='Rabby may flag “Unknown address” when it displays only '+j.arq.slice(0,6)+'…'+j.arq.slice(34,40)+'. Check View Raw. The last 64 hex characters of the deposit data must match this entire ARQ address.'
 const full=document.createElement('code')
 full.textContent=j.arq
 const note=document.createElement('p')
 note.textContent='Check the destination contract too. Stop if either value differs. Never send to the shortened preview.'
 const contract=document.createElement('code')
 contract.textContent=box
 details.append(summary,body,full,note,contract)
 $(parent).append(details)
}
function describe(parent,j){
 add(parent,'strong',fmt(j.n)+(j.out?' wGH0ST → GH0ST':' GH0ST → wGH0ST'))
 for(const line of j.out?['ARQ sender '+j.arq,'Robinhood recipient '+j.addr]:['Robinhood sender '+j.addr,'ARQ recipient '+j.arq])add(parent,'p',line)
}
$('submit').onclick=async()=>{
 if(!addr)return choose()
 if(out&&!available())return install()
 if(!arq())return $('signer').click()
 busy=true;display();say('notice','Checking balances and route…')
 const e=epoch
 try{
  const j={escrow:box,id:nonceId(),time:Date.now(),limited:location.hash==='#limited',out,addr,arq:arq(),n:units($('amount').value).toString()}
  const same=records().find(r=>!r.done&&r.out===out&&r.addr===addr&&r.arq===j.arq&&r.n===j.n&&(r.rh||r.batch||r.tx||r.approval||r.reg))
  if(same)return run(same)
  const a=await preflight(j)
  check(e===epoch&&j.n===units($('amount').value).toString()&&j.addr===addr,'Details changed. Review again.')
  if(j.out){say('notice','');return run(j,true)}
  dialog('Review transfer');describe('content',j)
  add('content','p','Robinhood escrow '+j.escrow)
  add('content','p',j.out?'Network fees '+fmt(costs(a))+' wGH0ST. The burn is permanent. Reserve payouts can be delayed.':'Robinhood gas is paid in ETH. GH0ST stays in escrow while wrapped. ARQ credit follows ten more blocks and proof verification.')
  if(location.hash==='#limited')add('content','p','Individual transactions · Maximum ETH fees 0.000009 approval and 0.000026 deposit. Reject higher wallet quotes.')
  explainAddress('content',j)
  add('content','button',j.out?'Prepare ARQ signature':'Continue to wallet',()=>{$('modal').close();run(j,true)}).className='primary'
  say('notice','')
 }catch(e){say('notice',errorText(e))}finally{busy=false;display()}
}
let session=0
function step(j,index,message){
 showStep(j,index)
 const labels=j.out?['Sign on ARQ','ARQ burn confirmed','Reserve payout','GH0ST delivered']:['Token approval','GH0ST deposited',j.count==null?'10 Robinhood blocks':j.count+' / 10 Robinhood blocks','ARQ proof and credit','wGH0ST delivered']
 if(j.batch)labels[0]='Wallet batch'
 say('progress','')
 labels.forEach((name,i)=>add('progress','li',name).className=i<index?'done':i===index?'current':'')
 say('message',message);say('links','')
 for(const [hash,label] of [[j.approval,'Approval'],[j.rh,'Robinhood deposit'],[j.paid,'Robinhood payout']]){
  if(/^0x[0-9a-f]{64}$/i.test(hash))link('links',label+' · '+short(hash)+' ↗','https://robinhoodchain.blockscout.com/tx/'+hash)
 }
 for(const id of [j.reg,j.tx])if(valid(id))link('links','ARQ receipt · '+short(id)+' ↗','/v1/transactions/'+id)
}
function button(title,fn){
 $('next').hidden=false;say('next',title)
 $('next').onclick=()=>{$('next').hidden=true;fn()}
}
$('back').onclick=()=>{
 leaveTransfer(out);session++;current=null;$('track').hidden=true;$('form').hidden=false
 say('notice','');balances()
}
async function run(j,send=false){
 const {box,base,instant}=routeContext(escrowFor(j))
 const id=++session
 if(!current||current.id!==j.id)openGuide(false)
 current=j;$('form').hidden=true;$('track').hidden=false;$('next').hidden=true
 say('summary','');describe('summary',j)
 step(j,0,'Checking transfer…')
 tick()
 const active=()=>{if(id!==session)throw Error('Closed')}
 async function wait(read){
   for(;;){
    active();const r=await read();active()
    if(r)return r
    await pause(750)
   }
 }
 async function mined(hash){
   check(/^0x[0-9a-f]{64}$/i.test(hash),'Check your wallet for the transaction hash.')
   const r=await wait(()=>rpc('eth_getTransactionReceipt',[hash]))
   check(Number(r.status)===1,'Transaction reverted. Check the receipt in your wallet.')
   const b=await rpc('eth_getBlockByNumber',[r.blockNumber,false])
   check(b?.hash===r.blockHash,'Waiting for a canonical receipt.')
   active();return r
 }
 async function sign(method,params){
  openRoute(await get("/v1/status"));active()
   if(j.limited||location.hash==='#limited'){
    check(method==='eth_sendTransaction','This fee-limited transfer needs a wallet with individual transaction fee controls.')
    const tx=params[0]
    const ceiling=tx.to===token?90000n:260000n
    const [quote,price]=await Promise.all([rpc('eth_estimateGas',[tx]),rpc('eth_gasPrice')])
    const limit=BigInt(quote)*120n/100n+1000n
    const maxPrice=BigInt(price)*2n
    check(limit<=ceiling&&maxPrice<=100000000n,'Fee limit exceeded. No transaction submitted.')
    Object.assign(tx,{gas:'0x'+limit.toString(16),maxFeePerGas:'0x'+maxPrice.toString(16),maxPriorityFeePerGas:'0x0'})
   }
   await pin(j);active()
   $('back').disabled=$('history').disabled=$('connect').disabled=true
   try{return await call(method,params)}
   finally{$('back').disabled=$('history').disabled=$('connect').disabled=false}
 }
 try{
  persist(j)
  if(!j.out){
   const raw=BigInt(j.n)*scale
   if(!j.rh&&!j.batch){
    if(j.approval){
      step(j,0,'Waiting for approval on Robinhood…')
      await mined(j.approval)
    }
    if(!send&&!j.approval){
     step(j,0,'Connect the original wallet to proceed.')
     return button('Continue',()=>run(j,true))
    }
    await preflight(j);active()
    const allowance=()=>read(token,'allowance',[j.addr,box])
    const deposit={to:box,data:abi.encodeFunctionData('deposit',[raw,'0x'+j.arq])}
    checkDeposit(deposit,j)
    if(await allowance()<raw){
     check(!j.approval,'The approval is insufficient. Review the wallet receipt.')
     const approve={to:token,data:abi.encodeFunctionData('approve',[box,raw])}
     let caps
     try{caps=await call('wallet_getCapabilities',[j.addr,['0x1237']])}catch{}
     active()
     if(!j.limited&&location.hash!=='#limited'&&caps?.['0x1237']?.atomic?.status==='supported'){
       step(j,0,'Confirm approval and deposit together in your wallet.')
       explainAddress('links',j)
       const result=await sign('wallet_sendCalls',[{version:'2.0.0',chainId:'0x1237',from:j.addr,atomicRequired:true,calls:[approve,deposit]}])
       j.started=Date.now();j.batch=result?.id||result;check(typeof j.batch==='string','Check the pending batch in your wallet.');persist(j)
     }else{
       step(j,0,'Approve exactly '+fmt(j.n)+' GH0ST in your wallet.')
       j.approval=await sign('eth_sendTransaction',[{from:j.addr,...approve}]);persist(j)
       step(j,0,'Waiting for your approval receipt…')
       await mined(j.approval)
       check(await allowance()===raw,'Unexpected allowance. Check your wallet before proceeding.')
     }
    }
    if(!j.batch){
     active();step(j,1,'Check the full ARQ address in your wallet before signing.')
     explainAddress('links',j)
     if(!send)return button('Confirm deposit',()=>run(j,true))
     await preflight(j);active()
     checkDeposit(deposit,j)
     await rpc('eth_call',[{from:j.addr,...deposit},'latest'])
     active()
     j.rh=await sign('eth_sendTransaction',[{from:j.addr,...deposit}]);j.started=Date.now();persist(j)
    }
   }
   if(!j.rh){
    step(j,1,'Waiting for the smart wallet batch…')
    await pin(j)
    const status=await wait(async()=>{
     const r=await call('wallet_getCallsStatus',[j.batch])
     check(Number(r.status)<400,'Batch failed. Check your wallet before trying again.')
     return Number(r.status)===200&&r
    })
    j.rh=status.receipts?.at(-1)?.transactionHash;check(j.rh,'Waiting for the batch receipt.');persist(j)
   }
   step(j,1,'Checking the payer, token transfer and ARQ address…')
   const r=await mined(j.rh), depositId=verifyRH(r,j)
   await wait(async()=>{
     const h=Number(await rpc('eth_blockNumber'));active()
     j.count=Math.min(10,Math.max(0,h-Number(r.blockNumber)))
     step(j,2,'Waiting for ten successor blocks.')
     return j.count===10
   })
   check((await mined(j.rh)).blockHash===r.blockHash,'Deposit block changed. Recheck before continuing.')
   step(j,3,'Waiting for the two providers to agree and ARQ validators to confirm the credit.')
   const c=await wait(()=>get(base+'credits/'+depositId+'.json',true))
   if(instant)check(getAddress(c.escrow)===box)
   check(c.deposit_id===depositId&&c.source.toLowerCase()===j.rh.toLowerCase()&&c.recipient===j.arq&&String(c.units)===j.n&&valid(c.tx)&&valid(c.proof))
   j.tx=c.tx;j.proof=c.proof;persist(j)
   const credit=await wait(()=>get('/v1/transactions/'+j.tx,true))
   verifyARQ(credit,j)
   step(j,5,'Delivered in ARQ block '+credit.height+' · '+credit.votes+' validator signatures.')
   if(box!==depositRoute()){say('message','This deposit belongs to the original escrow. Its balance stays separate.');return}
   button('Bridge back',async()=>{
    $('back').click();out=true;$('arq').value=j.arq;direction()
    const a=await getAccount(j.arq)
    const n=BigInt(j.n)-costs(a)
    $('amount').value=n>0n?fmt(n):'';display()
    if(addr!==j.addr)say('notice','Reconnect the original Robinhood account before continuing.')
   })
  }else{
   if(j.reg&&!j.tx){
    step(j,0,'Checking ARQ key registration…')
    verifyARQ(await wait(()=>get('/v1/transactions/'+j.reg,true)),j,true)
   }
   if(!j.tx){
    const ac=await preflight(j,true);active()
    const reg=!ac.registered
    check(!j.reg||!reg,'Registration is still being indexed. Check again shortly.')
    if(!send){
     step(j,0,'Confirm the withdrawal in your ARQ wallet.')
     return button('Open wallet',()=>available()?run(j,true):install())
    }
    step(j,0,reg?'Confirm registration and withdrawal in your wallet.':'Confirm the recipient and amount in your ARQ wallet.')
    const wires=await withdraw(j,ac,chain,box);active()
    // Verify both envelopes before submitting either, including the post-registration nonce.
    const hashes=wires.map((w,i)=>checkWire(w,j,i?{...ac,registered:true,nonce:String(BigInt(ac.nonce)+1n)}:ac))
    for(const [i,w] of wires.entries()){
     const now=await preflight(j,true);active()
     const hash=checkWire(w,j,now)
     check(hash===hashes[i])
     const key=now.registered?'tx':'reg'
     if(!j.started)j.started=Date.now()
     j[key]=hash;persist(j)
     step(j,0,key==='reg'?'Registering your account on ARQ…':'Submitting the signed burn…')
     const result=await fetch('/v1/transactions',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:w,signal:AbortSignal.timeout(45000)})
     if([400,403,413,415,422,429].includes(result.status)){
      delete j[key];persist(j);throw Error('ARQ rejected the request. Check the account before trying again.')
     }
     active()
     if(key==='reg'){
      verifyARQ(await wait(()=>get('/v1/transactions/'+j.reg,true)),j,true)
      await wait(async()=> (await getAccount(j.arq)).registered)
     }
    }
   }
   step(j,1,'Waiting for a Category 5 receipt…')
   verifyARQ(await wait(()=>get('/v1/transactions/'+j.tx,true)),j)
   step(j,2,'The relayer is checking the burn and sending GH0ST. Your receipt will appear here.')
   const p=await wait(()=>get(base+'payouts/'+j.tx+'.json',true))
   if(instant)check(getAddress(p.escrow)===box&&p.burn===j.tx)
   check(getAddress(p.recipient)===j.addr&&String(p.units)===j.n)
   j.paid=p.hash;persist(j)
   const r=await mined(p.hash);verifyRH(r,j)
   step(j,4,'Delivered in Robinhood block '+Number(r.blockNumber)+'. Recipient and amount match.')
  }
  j.done=true;j.finished??=Date.now();persist(j);tick()
 }catch(e){
  if(id!==session)return
  say('message',errorText(e))
  button('Recheck transfer',()=>run(j))
 }
}
function tick(){
 const j=current
 if(!j?.started){say('elapsed','');return}
 const delta=Math.max(0,Math.floor(((j.finished||Date.now())-j.started)/1000))
 say('elapsed',(j.done?'Receipt checked after ':'Submitted · ')+Math.floor(delta/60)+'m '+String(delta%60).padStart(2,'0')+'s')
}
setInterval(tick,500)
direction();refresh();setInterval(refresh,25000)
