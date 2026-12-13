// Disposable accounts for the isolated Qwen anchoring trial.
import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { Wallet, Transaction, concat, keccak256 } from 'ethers'
import { approve, chainId } from './approval.mjs'
import fs from 'node:fs'

const dir = process.argv[2]
const read = name => JSON.parse(fs.readFileSync(dir+'/'+name+'.json'))
const save = (name, obj) => fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(obj),{mode:0o600,flag:'wx'})
const {chain} = read('net/fixture')
if (chain === '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f') throw Error('trial only')
const plain = Wallet.createRandom(), secure = Wallet.createRandom()
const receiver = Wallet.createRandom().address.toLowerCase()
const a = ml.keygen(), b = slh.keygen()
save('funding',{chain,standard:plain.address.toLowerCase(),protected:secure.address.toLowerCase(),
  publicKey:concat([a.publicKey,b.publicKey])})
const fee = 1000000000n
const tx = (wallet,nonce,fields) => wallet.signTransaction({type:2,chainId,nonce,gasLimit:21000,
  maxPriorityFeePerGas:fee,maxFeePerGas:fee,...fields})
const workload = []
let paid = 0, anchored = 0
const sizes = [1,3,100,500,1000,2000]
const inputs = read('anchors')
async function block(n, anchor) {
  const entries = []
  for (let i=0;i<n;i++) entries.push({raw:await tx(plain,paid++,{to:receiver,value:fee})})
  const info = {n,entries}
  if (anchor) {
    info.payload = inputs[anchored]
    const raw = await tx(secure,anchored++,{to:secure.address,gasLimit:40000,data:info.payload})
    info.hash = keccak256(raw)
    const parsed = Transaction.from(raw)
    if (parsed.hash !== info.hash || parsed.to !== secure.address || parsed.value !== 0n ||
        parsed.data !== info.payload || parsed.nonce !== anchored-1) throw Error('anchor mismatch')
    entries.push({raw,proof:approve(chain,raw,secure.address,{ml:a.secretKey,slh:b.secretKey})})
  }
  workload.push(info)
}
try {
  await block(0,true)
  for (const [i,n] of sizes.entries()) {
    await block(n,i%2===1)
    await block(n,i%2===0)
  }
  save('workload',{receiver,workload})
} finally {
  a.secretKey.fill(0)
  b.secretKey.fill(0)
}
