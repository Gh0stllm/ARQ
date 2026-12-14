// Pin the asset ID for ARQ account reads, transfers and receipt verification.
// Never select a payment asset solely from the RPC response.
import {sha3_256} from '@noble/hashes/sha3.js'
import {hexToBytes,bytesToHex} from '@noble/hashes/utils.js'
export function isWrappedAsset(id){
 return typeof id==='string' && /^[a-f0-9]{40}$/.test(id) &&
  bytesToHex(sha3_256(hexToBytes(id)))==='df02b23899be13a564a2aaf8439a40bc27fbf9df4b5e6bf5f3eebee94523b0bd'
}
