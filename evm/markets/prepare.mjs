// Wallet-side read-only preparation. No key import or send method.
// Supply a trusted factory address from the eventual published deployment.
import {getAddress,keccak256,id,zeroPadValue,toQuantity,toBeHex,ZeroAddress} from 'ethers'
import {fundedAddress} from './luma-config.mjs'
import {lumaAddress,factoryAddress} from './release.mjs'
import {verifyPool} from './funded.mjs'
import {factory,market} from './compile.mjs'
import {validate,unit} from './web/math.mjs'
const policy='0x41525101000000000000000000000000000000fb'
export async function prepare(rpc,account,request){
 const from=getAddress(account)
 if(BigInt(await rpc('eth_chainId',[]))!==0x41525101n)throw Error('Wrong chain')
 if(await rpc('arq_accountPolicy',[from])!=='protected')throw Error('Protected account required')
 const call=(to,data)=>rpc('eth_call',[{from,to,data},'latest'])
 if(await call(policy,zeroPadValue(from,32))!==toBeHex(1,32))throw Error('Policy check unavailable')
 async function pinned(address,artifact){
  const code=await rpc('eth_getCode',[address,'latest'])
  if(keccak256(code)!==artifact.hash)throw Error('Unexpected contract')
 }
 const height=BigInt(await rpc('eth_blockNumber',[])),deadline=height+(request.action==='launch'?48n:12n)
 const action=request.action
 let value=0n,to,data,minimum,output
 if(action==='deploy')data=factory.code
 else{
  to=getAddress(request.factory)
  await pinned(to,factory)
  const ticker=request.ticker
  validate(action==='launch'?request.name:'Pair',ticker)
  const [address]=factory.abi.decodeFunctionResult('marketOf',await call(to,factory.abi.encodeFunctionData('marketOf',[id(ticker)])))
  if(action==='launch'){
   if(address!==ZeroAddress)throw Error('Ticker taken')
   data=factory.abi.encodeFunctionData('launch',[request.name,ticker,deadline])
  }else{
   if(!['buy','sell'].includes(action)||address===ZeroAddress)throw Error('Unknown market')
   to=getAddress(request.market)
   if(address===lumaAddress||ticker==='LUMA'){
    if(!fundedAddress||ticker!=='LUMA'||request.factory!==factoryAddress||address!==lumaAddress||to!==fundedAddress)throw Error('Legacy LUMA is read-only. Check the new listing.')
    await verifyPool(rpc,to)
   }else{
    if(address!==to)throw Error('Market changed')
    await pinned(to,market)
   }
   const amount=BigInt(request.amount),bps=BigInt(request.slippageBps)
   if(amount<=0n||bps<0n||bps>100n)throw Error('Invalid terms')
   const buying=action==='buy'
   ;[output]=market.abi.decodeFunctionResult('quote',await call(to,market.abi.encodeFunctionData('quote',[buying,amount])))
   minimum=(output*(10000n-bps)+9999n)/10000n
   if(request.floor!=null){
    const floor=BigInt(request.floor)
    if(floor<=0n||floor>output)throw Error('Price moved below your minimum. Refresh the DEX.')
    if(floor>minimum)minimum=floor
   }
   if(buying)value=amount*unit
   data=market.abi.encodeFunctionData(action,buying?[minimum,deadline]:[amount,minimum,deadline])
  }
 }
 const estimate=BigInt(await rpc('eth_estimateGas',[{from,to,data,value:toQuantity(value)}]))
 const gasLimit=estimate*11n/10n+5000n
 if(estimate<=0n||gasLimit>2000000n)throw Error('Gas limit')
 const maxFee=gasLimit*unit
 if(BigInt(await rpc('eth_getBalance',[from,'latest']))<value+maxFee)throw Error('Insufficient wGH0ST')
 const nonce=BigInt(await rpc('eth_getTransactionCount',[from,'latest']))
 if(BigInt(await rpc('eth_blockNumber',[]))>=deadline)throw Error('Stale quote')
 return {from,output,minimum,maxFee,deadline:action==='deploy'?null:deadline,
  transaction:{type:0,chainId:0x41525101,nonce,gasPrice:unit,gasLimit,to,data,value}}
}
