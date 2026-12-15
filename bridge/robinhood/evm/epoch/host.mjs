// Runs against local, finalized seat archives only. The command accepts no
// network-supplied recipient, certificate path, amount, signing digest or expiry.
import {ethers as e} from 'ethers'
import {readFileSync as read,existsSync,writeFileSync,renameSync,mkdirSync,openSync,fsyncSync,closeSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {box,verifier,token,guardian,operator,epoch,unit,loadPins,localBurn,signerAddress,signLocal,collect,heartbeat} from './production.mjs'
import {relay} from './relay.mjs'
import {outbox} from './outbox.mjs'
const [mode,group]=process.argv.slice(2),host=Number(group)
assert(['watch','sign','pay','verify','keys','checkpayer'].includes(mode)&&['0','1','2'].includes(group))
const pub='/var/lib/arq-instant-verified',folder='/var/lib/arq-instant-journal'
const context=loadPins(process.cwd())
const rpc=new e.JsonRpcProvider(mode==='keys'||mode==='checkpayer'?'https://robinhood-rpc.publicnode.com':'https://rpc.mainnet.chain.robinhood.com',4663,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1})
const view=(address,fields,extra=[])=>new e.Contract(address,[...Object.entries(fields).map(([n,t])=>'function '+n+'() view returns('+t+')'),...extra],rpc)
const escrow=view(box,{TOKEN:'address',ARQ:'bytes32',verifier:'address',guardian:'address',capacity:'uint256',singleLimit:'uint256',dayLimit:'uint256',paused:'bool',generation:'uint64',reserve:'uint256',usedToday:'uint256'},['function consumed(bytes32) view returns(bool)','function release(bytes)','event Released(bytes32 indexed burnId,address indexed recipient,uint256 tokenAmount,uint128 units)'])
const members=view(verifier,{escrow:'address',epoch:'bytes32',first:'uint64'},['function member(address) view returns(bool)'])
const erc=view(token,{},['function balanceOf(address) view returns(uint256)'])
function atomic(path,obj){
 writeFileSync(path+'.tmp',JSON.stringify(obj),{mode:0o644,flush:true})
 renameSync(path+'.tmp',path)
 const fd=openSync(path.slice(0,path.lastIndexOf('/')),'r')
 try{fsyncSync(fd)}finally{closeSync(fd)}
}
async function status(full=false){
 assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
 const head=await rpc.getBlock('latest'),opts={blockTag:head.number}
 assert(Math.abs(Date.now()/1000-head.timestamp)<45)
 if(full){
  for(const [contract,pins] of [[escrow,{TOKEN:token,ARQ:'0x'+context.pin.chain,verifier,guardian,capacity:10n*unit,singleLimit:unit,dayLimit:2n*unit}],[members,{escrow:box,epoch,first:79125n}]]){
   await Promise.all(Object.entries(pins).map(async ([key,v])=>assert.equal(await contract[key](opts),v)))
  }
  for(let i=0;i<12;i+=4)assert((await Promise.all(context.seats.slice(i,i+4).map(k=>members.member(k,opts)))).every(Boolean))
 }
 const [generation,paused,reserve,used,balance]=await Promise.all([escrow.generation(opts),escrow.paused(opts),escrow.reserve(opts),escrow.usedToday(opts),erc.balanceOf(box,opts)])
 assert(balance>=reserve&&reserve<=10n*unit&&used<=2n*unit)
 assert.equal((await rpc.getBlock(head.number)).hash,head.hash)
 return {generation,paused,reserve,used,now:head.timestamp,block:head.number}
}
const local=i=>'/var/lib/arq-epoch12/seat-'+i+'/val-'+i
function row(i,h){
 assert(Number.isSafeInteger(h)&&h>=86998)
 const line=read(local(i)+'/receipts/'+h,'ascii').trim()
 const x=Object.fromEntries(line.split(' ').map(pair=>pair.split('=')))
 assert(x.height===String(h)&&x.chain===context.pin.chain&&x.success==='true')
 return x
}
function committed(i,h){
 const raw=local(i)+'/blocks/'+h
 let data
 try{data=read(raw)}catch(err){
  if(err.code!=='ENOENT')throw err
  data=execFileSync('/usr/bin/zstd',['-q','-d','-M64MB','-c',raw+'.zst'],{timeout:6000,maxBuffer:36500000})
 }
 const commit={...row(i,h),height:h,parent:row(i,h-1).root}
 return {data,commit}
}
const json=path=>JSON.parse(read(path))
const enabled=()=>read('/etc/arq-instant-79125.enabled','utf8')===box.slice(2).toLowerCase()+'\n'
const nowSec=()=>Math.floor(Date.now()/1000)
function verifySeats(h){
 const roots=new Set()
 for(let seat=host*4;seat<host*4+4;seat++){
  const {data,commit}=committed(seat,h)
  roots.add(heartbeat(data,commit,context))
 }
 assert.equal(roots.size,1)
 return [...roots][0]
}
async function approvals(h,st){
 const expiry=180+60*Math.floor(st.now/60)
 const rows=[]
 let id
 for(let seat=host*4;seat<host*4+4;seat++){
  const {data,commit}=committed(seat,h)
  const req=localBurn(data,commit,context,st.generation,expiry,st.now)
  if(id===undefined)id=req.value.burnId
  assert.equal(id,req.value.burnId)
  const cost=req.value.units*1000000000n
  if(seat===host*4&&await escrow.consumed(id))return {consumed:true,id}
  assert(!st.paused&&st.reserve>=cost&&st.used+cost<=2n*unit)
  if(mode==='sign'){
   assert(enabled())
   rows.push({seat,signature:signLocal(req,seat,'/var/lib/arq-instant-standby-v1/seat-'+seat+'.pem',context.seats)})
  }
 }
 return {host,id,expiry,rows,height:h}
}
async function pay(h,packets){
 assert(host===0&&mode==='pay'&&enabled())
 const st=await status(true)
 const {commit}=json(pub+'/burns/'+h+'.json')
 assert.equal(commit.height,h)
 const data=read(pub+'/burns/'+h+'.bin')
 const id='0x'+commit.tx
 const expiry=packets.length?packets[0].expiry:st.now+120
 const req=localBurn(data,commit,context,st.generation,expiry,st.now)
 const done=await escrow.consumed(id)
 let signatures=[]
 if(!done){
  assert(!st.paused&&expiry>st.now+30&&st.generation>=2n)
  signatures=collect(req,context.seats,packets)
 }
 const submit=async(tx,burn)=>{
  assert(enabled()&&burn===id)
  const payer=new e.Wallet(read(process.env.CREDENTIALS_DIRECTORY+'/operator.key','utf8').trim(),rpc)
  assert.equal(payer.address,operator)
  const estimate=await rpc.estimateGas({...tx,from:operator})
  const price=BigInt(await rpc.send('eth_gasPrice',[]))
  const gasPrice=(price*115n+99n)/100n,gasLimit=(estimate*125n+99n)/100n
  assert(gasLimit*gasPrice<=10000000000000n)
  return outbox(folder,payer,escrow)(Object.assign(tx,{gasPrice,gasLimit,type:0}),burn)
 }
 const result=await relay({box:escrow,verifier:members,seats:context.seats,request:req,signatures,
    fromBlock:json(pub+'/burns/'+h+'.json').fromBlock,submit})
 atomic('/var/lib/arq-instant-payouts/'+commit.tx+'.json',result)
}
async function main(){
 if(mode==='pay'){
  const h=Number(process.argv[4])
  assert(Number.isSafeInteger(h)&&h>86998)
  return pay(h,JSON.parse(read(0,'utf8')))
 }
 const st=await status(mode==='verify'||mode==='sign')
 if(mode==='keys'){
  // Check possession without signing any digest or writing key material.
  for(let i=host*4;i<host*4+4;i++){
   const path='/var/lib/arq-instant-standby-v1/seat-'+i+'.pem'
   assert.equal(signerAddress(path),context.seats[i])
  }
  console.log(JSON.stringify({host,keys:4,paused:st.paused,generation:String(st.generation)}))
  return
 }
 if(mode==='checkpayer'){
  const payer=new e.Wallet(read(process.env.CREDENTIALS_DIRECTORY+'/operator.key','utf8').trim(),rpc)
  assert.equal(payer.address,operator)
  assert((await rpc.getBalance(operator))>=10000000000000n)
  assert.equal(await rpc.getTransactionCount(operator,'latest'),await rpc.getTransactionCount(operator,'pending'))
  console.log(JSON.stringify({operator,paused:st.paused,generation:String(st.generation)}))
  return
 }
 if(mode==='verify'){
  const h=Number(process.argv[4])
  console.log(JSON.stringify({host,height:h,root:verifySeats(h),head:st.block,paused:st.paused,reserve:String(st.reserve),generation:String(st.generation)}))
  return
 }
 const h=Number(process.argv[4])
 assert(Number.isSafeInteger(h)&&h>86998)
 process.stdout.write(JSON.stringify(await approvals(h,st)))
}
try{await main()}catch{console.error('Local certificate or routing check pending');process.exitCode=1}finally{rpc.destroy()}
