import {concat,getAddress,getCreateAddress,id,keccak256,toQuantity,ZeroAddress} from 'ethers'
import {factory,market,funded} from './compile.mjs'
import {factoryAddress,lumaAddress} from './release.mjs'
import {issuer,predicted,seed,fundedAddress} from './luma-config.mjs'
import {unit,supply} from './web/math.mjs'

const requireMatch=ok=>{if(!ok)throw Error('LUMA deployment or market state changed. Stop and verify.')}
async function read(rpc,to,c,name,...args){
 const data=c.abi.encodeFunctionData(name,args)
 return c.abi.decodeFunctionResult(name,await rpc('eth_call',[{to,data},'latest']))[0]
}
const code=(rpc,address)=>rpc('eth_getCode',[address,'latest'])
const nonce=async(rpc,address,tag='latest')=>BigInt(await rpc('eth_getTransactionCount',[address,tag]))
export const creation=deadline=>concat([funded.code,funded.abi.encodeDeploy([lumaAddress,seed,deadline])])
export async function verifyOriginal(rpc){
 const [pad,old,registered,symbol,reserve,stock]=await Promise.all([
  code(rpc,factoryAddress),code(rpc,lumaAddress),read(rpc,factoryAddress,factory,'marketOf',id('LUMA')),
  read(rpc,lumaAddress,market,'symbol'),read(rpc,lumaAddress,market,'reserve'),read(rpc,lumaAddress,market,'balanceOf',lumaAddress)])
 requireMatch(keccak256(pad)===factory.hash&&keccak256(old)===market.hash&&registered===lumaAddress&&symbol==='LUMA')
 requireMatch(reserve===0n&&stock===supply)
}
export async function preflight(rpc,from){
 requireMatch(!fundedAddress&&from===issuer&&getCreateAddress({from,nonce:3})===predicted)
 const [chain,gas,kind,seq,pending,at,targetNonce]=await Promise.all([
  rpc('eth_chainId',[]),rpc('eth_gasPrice',[]),rpc('arq_accountPolicy',[from]),nonce(rpc,from),nonce(rpc,from,'pending'),
  code(rpc,predicted),nonce(rpc,predicted),verifyOriginal(rpc)])
 requireMatch(BigInt(chain)===0x41525101n&&BigInt(gas)===unit&&kind==='protected'&&seq===3n&&pending===seq&&at==='0x'&&targetNonce===0n)
}
export async function seedReview(rpc,from){
 await preflight(rpc,from)
 const deadline=BigInt(await rpc('eth_blockNumber',[]))+48n
 const data=creation(deadline),value=seed*unit
 const estimate=BigInt(await rpc('eth_estimateGas',[{from,data,value:toQuantity(value)}]))
 const gasLimit=estimate*11n/10n+5000n,maxFee=gasLimit*unit
 requireMatch(estimate>0n&&gasLimit<=1500000n&&BigInt(await rpc('eth_getBalance',[from,'latest']))>=value+maxFee)
 return {deadline,maxFee,transaction:{type:0,chainId:0x41525101,nonce:3,gasPrice:unit,gasLimit,to:null,data,value}}
}
export async function verifyPool(rpc,to){
 requireMatch(to===predicted)
 const [runtime,previous,amount,symbol,total]=await Promise.all([code(rpc,to),
  ...['predecessor','initialReserve','symbol','totalSupply'].map(name=>read(rpc,to,funded,name))])
 requireMatch(keccak256(runtime)===funded.hash&&previous===lumaAddress&&amount===seed&&symbol==='LUMA'&&total===supply)
}
export async function verifySeed(rpc,r){
 requireMatch(r.status==='0x1'&&getAddress(r.from)===issuer&&r.to===null&&getAddress(r.contractAddress)===predicted)
 requireMatch(r.logs.length===2&&r.logs.every(log=>getAddress(log.address)===predicted&&!log.removed))
 const [m,s]=r.logs.map(log=>funded.abi.parseLog(log))
 requireMatch(m.name==='Transfer'&&m.args[0]===ZeroAddress&&m.args[1]===predicted&&m.args[2]===supply)
 requireMatch(s.name==='Seeded'&&s.args[0]===issuer&&s.args[1]===lumaAddress&&s.args[2]===seed)
 await verifyPool(rpc,predicted)
}
