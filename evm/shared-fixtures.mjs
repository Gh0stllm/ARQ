// One payment per EVM trial block. Ephemeral keys never leave this process.
import fs from 'node:fs'
import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { Wallet, concat, keccak256 } from 'ethers'
import { approve, chainId } from './approval.mjs'

const dir = process.argv[2]
const {chain} = JSON.parse(fs.readFileSync(dir+'/net/fixture.json'))
if (chain === '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f') throw Error('trial only')
const save = (name, data) => fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(data),{mode:0o600,flag:'wx'})
const plain = Wallet.createRandom(), secure = Wallet.createRandom()
const receiver = Wallet.createRandom().address.toLowerCase()
const a = ml.keygen(), b = slh.keygen()
save('funding',{chain,standard:plain.address.toLowerCase(),protected:secure.address.toLowerCase(),
  publicKey:concat([a.publicKey,b.publicKey])})
const payments = []
const fee = 1000000000n
try {
  for (const signer of [plain, secure]) {
    for (let nonce=0;nonce<2;nonce++) {
      const raw = await signer.signTransaction({type:2,chainId,nonce,gasLimit:21000,to:receiver,
        value:fee,maxPriorityFeePerGas:fee,maxFeePerGas:fee})
      const entry = {raw}
      if (signer === secure) entry.proof = approve(chain,raw,secure.address,{ml:a.secretKey,slh:b.secretKey})
      payments.push({entry,hash:keccak256(raw)})
    }
  }
  save('payments',{receiver,payments})
} finally {
  a.secretKey.fill(0)
  b.secretKey.fill(0)
}
