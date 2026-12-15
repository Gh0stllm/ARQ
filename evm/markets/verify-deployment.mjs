// Read-only. Provide a deployment transaction hash, never key material.
import assert from 'node:assert/strict'
import {keccak256,getAddress,getCreateAddress,zeroPadValue,toBeHex} from 'ethers'
import {rpc,verified} from './verified-transaction.mjs'
import {expectedFactory} from './release.mjs'
import {factory} from './compile.mjs'
const hash=process.argv[2]
const {r,tx,height,seats}=await verified(hash)
assert(tx.to===null&&tx.nonce===1&&getAddress(r.contractAddress)===expectedFactory)
assert(tx.data===factory.code&&tx.chainId===0x41525101n&&tx.value===0n&&tx.gasPrice===1000000000n&&tx.gasLimit<=1700000n)
assert(getCreateAddress({from:tx.from,nonce:tx.nonce})===expectedFactory)
assert.equal(await rpc('arq_accountPolicy',[tx.from]),'protected')
assert.equal(await rpc('eth_call',[{to:'0x41525101000000000000000000000000000000fb',data:zeroPadValue(tx.from,32)},'latest']),toBeHex(1,32))
assert.equal(keccak256(await rpc('eth_getCode',[expectedFactory,'latest'])),factory.hash)
console.log(JSON.stringify({height,hash,seats,root:r.blockHash,address:expectedFactory,runtime:factory.hash,gasUsed:Number(BigInt(r.gasUsed))}))
