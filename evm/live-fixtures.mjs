// Disposable keys only. The test harness overlays funds in memory.
import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { Wallet, concat, getCreateAddress, getBytes, Transaction } from 'ethers'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
const folder=process.argv[2], wallet=Wallet.createRandom()
const chainId=0x41525101, to=wallet.address, fee=10n**9n
const a=ml.keygen(), b=slh.keygen()
const domain=Buffer.from('ARQ_EVM_APPROVAL_V1')
const chain=Buffer.from('72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f','hex')
fs.mkdirSync(folder,{recursive:true})
const save=(name,data)=>fs.writeFileSync(folder+'/'+name,data,{mode:0o600})
save('payer',getBytes(to))
async function write(name,nonce,args={},protect=false){
 const raw=await wallet.signTransaction({type:0,gasPrice:fee,gasLimit:21000,chainId,to,nonce,value:10n**16n,...args})
 const bytes=Buffer.from(getBytes(raw))
 const n=Buffer.alloc(4); n.writeUInt32LE(bytes.length)
 const parts=[Buffer.from('ARQ_EVM_LIVE_V1'),n,bytes]
 if(protect){
  const digest=createHash('sha3-256').update(domain).update(chain).update(getBytes(to)).update(getBytes(Transaction.from(raw).hash)).digest()
  parts.push(ml.sign(digest,a.secretKey,{context:domain}),slh.sign(digest,b.secretKey,{context:domain}))
 }
 save(name,Buffer.concat(parts))
}
await write('self',0)
await write('wrong',0,{chainId:0x41525105})
await write('dust',0,{value:1n})
await write('expensive',0,{gasPrice:2n*fee})
await write('overspend',0,{value:2n*10n**18n})
await write('deploy',1,{to:null,data:'0x6005600c60003960056000f360006000fd',gasLimit:100000,value:0n})
await write('revert',2,{to:getCreateAddress({from:to,nonce:1}),gasLimit:50000,value:0n})
await write('enroll',3,{to:'0x41525101000000000000000000000000000000fd',gasLimit:100000,value:0n,data:concat([a.publicKey,b.publicKey])},true)
await write('unsigned',4)
await write('dual',4,{type:2,gasPrice:undefined,maxPriorityFeePerGas:fee,maxFeePerGas:fee},true)
a.secretKey.fill(0); b.secretKey.fill(0)
