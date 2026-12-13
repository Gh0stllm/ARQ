// Approval primitive for isolated wallets. Never forward a secret to the RPC.
import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { Transaction, getBytes, concat } from 'ethers'
import { createHash } from 'node:crypto'
const context = new TextEncoder().encode('ARQ_EVM_APPROVAL_V1')
export const chainId = 0x41525105
export function approve(chain, raw, expected, keys) {
  const tx = Transaction.from(raw)
  if (tx.chainId !== BigInt(chainId) || tx.from !== expected || !/^[0-9a-f]{64}$/.test(chain)) {
    throw Error('Chain or signer mismatch')
  }
  const digest = createHash('sha3-256').update(context).update(Buffer.from(chain,'hex'))
    .update(getBytes(tx.from)).update(getBytes(tx.hash)).digest()
  return concat([ml.sign(digest,keys.ml,{context}), slh.sign(digest,keys.slh,{context})])
}
