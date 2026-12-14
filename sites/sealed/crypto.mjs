import { ml_kem1024 } from '../../evm/node_modules/@noble/post-quantum/ml-kem.js'
import { sha3_256 } from '../../evm/node_modules/@noble/hashes/sha3.js'
import { hkdf } from '../../evm/node_modules/@noble/hashes/hkdf.js'
import { concatBytes } from '../../evm/node_modules/@noble/hashes/utils.js'
import { chacha20poly1305 } from '../../evm/node_modules/@noble/ciphers/chacha.js'

const encoder = new TextEncoder()
const nonce = new Uint8Array(12) // one frame per one-use directional key
function decode(s, n) {
  if (typeof s !== 'string' || s.length !== 4 * Math.ceil(n / 3)) throw Error()
  const bytes = Uint8Array.from(atob(s), c => c.charCodeAt(0))
  if (bytes.length !== n) throw Error()
  return bytes
}

export function seal(model, ticket, message) {
  if (!['qwen','gemma','phi'].includes(model) || !/^[a-f0-9]{48}$/.test(ticket.id)) throw Error()
  const pk = decode(ticket.key, 1568)
  const frame = new Uint8Array(4098)
  const { written, read } = encoder.encodeInto(message, frame.subarray(2))
  if (!written || read !== message.length || (model === 'qwen' && written > 512)) throw Error()
  new DataView(frame.buffer).setUint16(0, written)
  const { cipherText, sharedSecret } = ml_kem1024.encapsulate(pk)
  let keys, request
  try {
    const binding = sha3_256(concatBytes(encoder.encode('ARQ_ENCRYPTED_CHAT_V1/' + model), pk, cipherText))
    keys = hkdf(sha3_256, sharedSecret, binding, encoder.encode('request/response'), 64)
    request = chacha20poly1305(keys.subarray(0,32), nonce, binding).encrypt(frame)
    const body = {id:ticket.id, box:btoa(String.fromCharCode(...cipherText, ...request))}
    let used = false
    const destroy = () => { used = true; keys.fill(0) }
    return { body, destroy, open(reply) {
      if (used) throw Error()
      let result
      try {
        result = chacha20poly1305(keys.subarray(32), nonce, binding).decrypt(decode(reply.box,8210))
        const n = new DataView(result.buffer,result.byteOffset).getUint16(0)
        if (!n || n>8192 || result.subarray(2+n).some(Boolean)) throw Error()
        return new TextDecoder('utf-8',{fatal:true}).decode(result.subarray(2,2+n))
      } finally {
        result?.fill(0)
        destroy()
      }
    }}
  } catch (e) {
    keys?.fill(0)
    throw e
  } finally {
    sharedSecret.fill(0)
    frame.fill(0)
  }
}
