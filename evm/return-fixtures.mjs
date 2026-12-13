// Disposable signed inputs. Only the test binary overlays test credit.
import {makeReturn} from './wallet/return.mjs'
import {Wallet,getBytes} from 'ethers'
import fs from 'node:fs'
const folder=process.argv[2],owner=Wallet.createRandom(),amount=999836051n
fs.mkdirSync(folder,{recursive:true})
const save=(name,b)=>fs.writeFileSync(folder+'/'+name,b)
save('owner',getBytes(owner.address))
const intent=makeReturn(owner.address,0,amount)
save('burn',intent.wire)
async function sign(name,{tx},overrides={}){
 const {gas,...rest}=tx
 const raw=getBytes(await owner.signTransaction({type:0,chainId:0x41525101,nonce:0,gasLimit:gas,...rest,...overrides}))
 const n=Buffer.alloc(4);n.writeUInt32LE(raw.length)
 save(name,Buffer.concat([Buffer.from('ARQ_EVM_LIVE_V1'),n,raw]))
}
await sign('return',intent)
await sign('redirect',makeReturn(Wallet.createRandom().address,0,amount))
await sign('stale',makeReturn(owner.address,1,amount))
await sign('short',intent,{value:BigInt(intent.tx.value)-10n**9n})
await sign('altered',intent,{data:intent.tx.data.slice(0,-2)+(intent.tx.data.endsWith('41')?'42':'41')})
const partial=makeReturn(owner.address,0,900000000n)
await sign('partial',partial)
save('partial-burn',partial.wire)
await sign('high-gas',partial,{gasLimit:205452})
await sign('wrong-price',partial,{gasPrice:2000000000n})
await sign('type2',intent,{type:2,gasPrice:null,maxFeePerGas:1000000000n,maxPriorityFeePerGas:1000000000n})
