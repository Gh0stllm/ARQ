// Reconcile a lost Robinhood wallet response using canonical, read-only RPC.
// Never reissue eth_sendTransaction. Only an exact match may resume the route.
import {id,zeroPadValue,toQuantity,toBeHex} from 'ethers'

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase()
export async function locateMined(rpc,tx,token,box){
 if(await rpc('eth_chainId')!=='0x1237')throw Error('Wrong Robinhood chain.')
 const approval=same(tx.to,token)
 if(!approval&&!same(tx.to,box))throw Error('Unknown bridge contract.')
 if(BigInt(await rpc('eth_getTransactionCount',[tx.from,'latest']))<=BigInt(tx.nonce))return null
 const height=BigInt(await rpc('eth_blockNumber'))
 const logs=await rpc('eth_getLogs',[{address:token,
  fromBlock:toQuantity(height>2048n?height-2048n:0n),toBlock:toQuantity(height),
  topics:[id(approval?'Approval(address,address,uint256)':'Transfer(address,address,uint256)'),zeroPadValue(tx.from,32),zeroPadValue(box,32)]}])
 const candidates=[...new Set(logs.filter(l=>!l.removed).map(l=>l.transactionHash))].reverse().slice(0,8)
 for(const hash of candidates){
  const t=await rpc('eth_getTransactionByHash',[hash])
  if(!t||!same(t.hash,hash)||!same(t.from,tx.from)||BigInt(t.nonce)!==BigInt(tx.nonce))continue
  if(!same(t.to,tx.to)||!same(t.input,tx.data)||BigInt(t.value)!==0n)throw Error('Robinhood nonce used by a different request.')
  const r=await rpc('eth_getTransactionReceipt',[hash])
  if(!r||r.status!=='0x1'||!same(r.transactionHash,hash)||!same(t.blockHash,r.blockHash))return null
  const block=await rpc('eth_getBlockByNumber',[r.blockNumber,false])
  if(same(block?.hash,r.blockHash))return hash
 }
 return null
}

export async function submitOnce(send,lookup,delay=pause){
 let finished=false
 const monitor=(async()=>{
  for(let i=0;i<60&&!finished;i++){
   await delay(i===0?3500:2500)
   if(finished)return
   let hash
   try{hash=await lookup()}catch{continue}
   if(hash)return hash
  }
  if(!finished)throw Error('Wallet response timed out. Check Robinhood activity before retrying.')
 })()
 const request=Promise.resolve().then(send).catch(async error=>{
  if(error?.code===4001)throw error
  if(!/timeout|timed out|network|fail to create|disconnected|fetch/i.test(error?.message||''))throw error
  return monitor
 })
 try{return await Promise.race([request,monitor])}finally{finished=true}
}

// A wallet can return a mined receipt while its latest allowance still
// reflects the preceding block. Only repeat reads of the previous value.
export async function confirmApproval(receipt,{hash,owner,token,box,amount,previous},readAllowance,delay=pause){
 const events=receipt?.logs?.filter(l=>same(l.address,token)&&same(l.topics?.[0],id('Approval(address,address,uint256)')))
 const event=events?.[0]
 if(receipt?.status!=='0x1'||!same(receipt.transactionHash,hash)||!same(receipt.from,owner)||!same(receipt.to,token)||
    events?.length!==1||event.removed||event.topics.length!==3||
    !same(event.topics[1],zeroPadValue(owner,32))||!same(event.topics[2],zeroPadValue(box,32))||
    !same(event.data,toBeHex(amount,32)))throw Error('Approval receipt mismatch. Check Robinhood activity.')
 for(let attempt=0;attempt<10;attempt++){
  if(attempt)await delay(450)
  const current=await readAllowance()
  if(current===amount)return
  if(current!==previous)throw Error('Allowance changed. Check Robinhood activity.')
 }
 throw Error('Approval mined. Allowance still out of date. Check Robinhood activity before retrying.')
}
