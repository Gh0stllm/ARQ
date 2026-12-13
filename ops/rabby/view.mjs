import {EVM} from '@ethereumjs/evm'
import {Common, Hardfork} from '@ethereumjs/common'
import {Address} from '@ethereumjs/util'
import {keccak256} from 'ethereum-cryptography/keccak.js'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

export const CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
export const ID=0x415251
export const TOKEN='0x4152510000000000000000000000000000000001'
const zero='0x'+'00'.repeat(32)
const hex=b=>'0x'+Buffer.from(b).toString('hex')
const bytes=s=>Buffer.from(s.slice(2),'hex')
const qty=n=>'0x'+n.toString(16)
const word=n=>'0x'+BigInt(n).toString(16).padStart(64,'0')
const key=(addr,slot)=>hex(keccak256(Buffer.concat([bytes(word(addr)),bytes(word(slot))])))
const fail=(code,message)=>{throw Object.assign(new Error(message),{rpc:code})}
const valid=ok=>{if(!ok)fail(-32602,'Invalid parameters')}
const address=a=>{valid(typeof a==='string'&&/^0x[0-9a-f]{40}$/i.test(a));return a.toLowerCase()}
const quantity=n=>typeof n==='string'&&/^0x(0|[1-9a-f][0-9a-f]{0,63})$/i.test(n)
export function alias(id){
 valid(typeof id==='string'&&/^[0-9a-f]{64}$/i.test(id))
 return '0x'+createHash('sha3-256').update('ARQ_RABBY_VIEW_V1').update(Buffer.from(CHAIN+id,'hex')).digest('hex').slice(-40)
}

export async function projection(output,timestamp,code){
 const [header,...rows]=output.trim().split('\n')
 const [height,root,parent,body,precommits,seats]=header.split(' ')
 const h=Number(height), number=qty(h)
 assert(Number.isSafeInteger(h)&&h>=4&&rows.length)
 const accounts=new Map(), storage=new Map([[word(2),'0x'+root],[word(3),word(h)]])
 for(const row of rows){
  const [id,short,native,wrapped]=row.split(' ')
  const addr=alias(id)
  assert(addr==='0x'+short&&addr!==TOKEN&&!accounts.has(addr)&&BigInt(addr)>65535n)
  accounts.set(addr,{id,native,wrapped})
  storage.set(key(addr,0),word(wrapped))
  storage.set(key(addr,1),'0x'+id)
 }
 const common=Common.custom({chainId:ID,networkId:ID},{hardfork:Hardfork.Shanghai})
 const evm=await EVM.create({common})
 const token=Address.fromString(TOKEN)
 // Fixed storage image. Never execute user-provided code or accept overrides.
 evm.stateManager.getContractStorage=async (a,k)=>{
  assert(a.equals(token))
  return bytes(storage.get(hex(k))??zero)
 }
 let queue=Promise.resolve()
 const calls=new Map()
 async function call(data){
  if(calls.has(data))return calls.get(data)
  const task=queue.then(async()=>{
   const result=await evm.runCode({code,data:bytes(data),to:token,isStatic:true,gasLimit:80000n})
   if(result.exceptionError)fail(3,'Read call reverted')
   const value=hex(result.returnValue)
   if(calls.size<128)calls.set(data,value)
   return value
  })
  queue=task.catch(()=>{})
  return task
 }
 const block={number,hash:'0x'+root,parentHash:'0x'+parent,stateRoot:'0x'+root,
  timestamp:qty(timestamp),transactions:[],uncles:[],nonce:'0x0000000000000000',
  miner:'0x'+'00'.repeat(20),logsBloom:'0x'+'00'.repeat(256),difficulty:'0x0',totalDifficulty:'0x0',
  gasUsed:'0x0',gasLimit:'0x0',size:'0x0',extraData:'0x'+body,mixHash:zero,
  transactionsRoot:hex(keccak256(Buffer.from([128]))),receiptsRoot:hex(keccak256(Buffer.from([128]))),
  sha3Uncles:hex(keccak256(Buffer.from([192])))}
 const finality={chain:CHAIN,height:h,root,parent,body,precommits:Number(precommits),
  seats:seats.split(',').map(Number),profile:'ARQ_CAT5_BLOCK_V1',readOnly:true}
 const current=tag=>['latest','safe','finalized',number].includes(tag)
 function at(tag){
  if(!current(tag))fail(-32001,'Only the current certified state is available')
 }
 async function rpc(method,p){
  const size=(n,max=n)=>valid(p.length>=n&&p.length<=max)
  const [a,b,c]=p
  switch(method){
   case 'eth_chainId':size(0);return qty(ID)
   case 'net_version':size(0);return String(ID)
   case 'web3_clientVersion':size(0);return 'ARQ/RabbyWatch/v1'
   case 'eth_syncing':size(0);return false
   case 'eth_accounts':size(0);return []
   case 'eth_blockNumber':size(0);return number
   case 'arq_getFinality':size(0);return finality
   case 'arq_getWatchAddress':size(1);return alias(a)
   case 'arq_getAccount':size(1);return accounts.get(address(a))??null
   case 'eth_getBlockByHash':size(2);valid(typeof b==='boolean'&&typeof a==='string'&&/^0x[0-9a-f]{64}$/i.test(a));return a.toLowerCase()===block.hash?block:null
   case 'eth_getBlockByNumber':size(2);valid(typeof b==='boolean')
    if(current(a))return block
    if(quantity(a)&&BigInt(a)>BigInt(h))return null
    return at(a)
   case 'eth_getBalance':size(1,2);at(b??'latest')
    return qty(BigInt(accounts.get(address(a))?.native??0)*1000000000n)
   case 'eth_getTransactionCount':size(1,2);address(a);at(b??'latest');return '0x0'
   case 'eth_getCode':size(1,2);at(b??'latest');return address(a)===TOKEN?hex(code):'0x'
   case 'eth_getStorageAt':size(2,3);at(c??'latest');valid(quantity(b)||typeof b==='string'&&/^0x[0-9a-f]{64}$/i.test(b))
    return address(a)===TOKEN?storage.get(word(b))??zero:zero
   case 'eth_call':{
    size(1,2);at(b??'latest')
    valid(a&&typeof a==='object'&&address(a.to)===TOKEN&&(!('value' in a)||a.value==='0x0'))
    valid(!('data' in a&&'input' in a)||a.data===a.input)
    const data=a.data??a.input
    valid(typeof data==='string'&&/^0x[0-9a-f]{8}([0-9a-f]{64})?$/i.test(data))
    return call(data.toLowerCase())
   }
   case 'eth_sendRawTransaction':case 'eth_sendTransaction':case 'eth_estimateGas':
   case 'eth_sign':case 'personal_sign':case 'wallet_sendCalls':
    fail(4200,'ARQ watch network. Use GH0ST Wallet and a full native ARQ address to send.')
   default:fail(-32601,'Method unavailable on ARQ watch network')
  }
 }
 return {h,root,parent,rpc}
}
