import assert from 'node:assert/strict'
import {rpc,verified} from './verified-transaction.mjs'
import {verifySeed,creation,preflight} from './funded.mjs'
import {issuer,predicted,seed} from './luma-config.mjs'
import {funded} from './compile.mjs'
import {unit} from './web/math.mjs'
if(process.argv[2]==='--preflight'){
 await preflight(rpc,issuer)
 console.log('Preflight passed',predicted,funded.hash)
}else{
 const {tx,r,seats,height}=await verified(process.argv[2])
 const deadline=BigInt('0x'+tx.data.slice(-64))
 assert(tx.from===issuer&&tx.to===null&&tx.nonce===3&&tx.value===seed*unit&&tx.gasLimit<=1500000n)
 assert(deadline>=BigInt(height)&&deadline<=BigInt(height)+60n&&tx.data===creation(deadline))
 await verifySeed(rpc,r)
 console.log(JSON.stringify({hash:tx.hash,address:predicted,height,seats,root:r.blockHash,runtime:funded.hash,seed:String(seed),gas:String(BigInt(r.gasUsed))}))
}
