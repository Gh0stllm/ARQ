// Disposable signed inputs. Only the test binary overlays test credit.
import {makeReturn,legacyFixture} from './wallet/return.mjs'
import {review} from './wallet/typed.mjs'
import {Wallet,getBytes,keccak256} from 'ethers'
import fs from 'node:fs'
const folder=process.argv[2],owner=Wallet.createRandom(),amount=999836051n
fs.mkdirSync(folder,{recursive:true})
const save=(name,b)=>fs.writeFileSync(folder+'/'+name,b)
save('owner',getBytes(owner.address))
const intent=legacyFixture(owner.address,0,amount)
save('burn',intent.wire)
async function sign(name,{tx},overrides={}){
 const {gas,...rest}=tx
 const raw=getBytes(await owner.signTransaction({type:0,chainId:0x41525101,nonce:0,gasLimit:gas,...rest,...overrides}))
 const n=Buffer.alloc(4);n.writeUInt32LE(raw.length)
 save(name,Buffer.concat([Buffer.from('ARQ_EVM_LIVE_V1'),n,raw]))
}
await sign('return',intent)
await sign('redirect',legacyFixture(Wallet.createRandom().address,0,amount))
await sign('stale',legacyFixture(owner.address,1,amount))
await sign('short',intent,{value:BigInt(intent.tx.value)-10n**9n})
await sign('altered',intent,{data:intent.tx.data.slice(0,-2)+(intent.tx.data.endsWith('41')?'42':'41')})
const partial=legacyFixture(owner.address,0,900000000n)
await sign('partial',partial)
save('partial-burn',partial.wire)
await sign('high-gas',partial,{gasLimit:205452})
await sign('wrong-price',partial,{gasPrice:2000000000n})
await sign('type2',intent,{type:2,gasPrice:null,maxFeePerGas:1000000000n,maxPriorityFeePerGas:1000000000n})

const height=BigInt(process.argv[3])
const toBody=encoded=>{
 const raw=getBytes(encoded),size=Buffer.alloc(4)
 size.writeUInt32LE(raw.length)
 return Buffer.concat([Buffer.from('ARQ_EVM_LIVE_V1'),size,raw])
}
async function typed(name,intent,n,end,change={}){
 const request=review(intent,owner.address,n,0n,end)
 const {domain,types,message}=request.request
 const signature=await owner.signTypedData(domain,{ReturnToRobinhood:types.ReturnToRobinhood},{...message,...change})
 if(Object.keys(change).length){
  const valid=getBytes(await typed('valid-'+name,intent,n,end))
  valid.set(getBytes(signature),valid.length-65)
  save(name,toBody(valid))
  return
 }
 const raw=request.encode(signature)
 save(name,toBody(raw))
 return raw
}
const raw=await typed('typed',intent,amount,height+40n)
save('typed-id',getBytes(keccak256(raw)))
const release={first:79125,roster:'8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6',
 epoch:'a7511138cc2c2fd969408546a3271d9d5928961f42bc75b0433dd17f7c0fdf15',generation:2}
const instant=makeReturn(owner.address,0,amount,release)
save('instant-burn',instant.wire)
await sign('instant-return',instant)
await typed('instant-typed',instant,amount,height+40n)
await sign('instant-redirect',makeReturn(Wallet.createRandom().address,0,amount,release))

await typed('typed-partial',partial,900000000n,height+40n)
await typed('typed-expired',intent,amount,height)
await typed('typed-future',intent,amount,height+100n)
for(const [k,v] of Object.entries({nonce:5,recipient:Wallet.createRandom().address,feeWGH0ST:'0',receiveGH0ST:'10',destinationChainId:1,gasLimit:205452,gasPriceWei:1,callHash:keccak256('0x')})){
 await typed('typed-'+k,intent,amount,height+40n,{[k]:v})
}
for(const [name,index] of [['time',8],['payload',231],['signature',7300],['parity',7321]]){
 const bytes=getBytes(raw);bytes[index]^=1
 save('typed-'+name,toBody(bytes))
}
save('typed-extra',toBody(Buffer.concat([getBytes(raw),Buffer.alloc(1)])))
