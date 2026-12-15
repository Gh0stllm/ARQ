// Successor-only offline admission. The anchor is installed independently by
// this host's dual-RPC scanner, never read from a proposed ARQ transaction.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,statSync} from 'node:fs'
import {verifyTenConfirmations} from './ten-confirmations.mjs'

const [file,digest,box,mode,...extra]=process.argv.slice(2)
assert.equal(mode,'--instant')
assert.equal(extra.length,0)
const rolling=box==='0x832702ba2a6f584dd1fbb8c6659b766fb192a348'
assert(rolling||box==='0x06749a7162b0de81ff6d28466b6f58428778a01a')
assert.match(digest,/^[a-f0-9]{64}$/)
assert(statSync(file).size<=33554432)
const raw=readFileSync(file)
assert.equal(createHash('sha3-256').update(raw).digest('hex'),digest)
const {policy,anchorHeight:number,proof}=JSON.parse(raw)
assert.equal(policy,'robinhood-rpc-agreement-10-v1')
assert(Number.isSafeInteger(number)&&number>(rolling?138502770:138349846))
const hash=readFileSync('/var/lib/arq-instant-verified/anchors/'+number,'utf8').trim()
assert.match(hash,/^0x[0-9a-f]{64}$/)
const d=verifyTenConfirmations(proof,{hash,number},box)
assert.match(d.id,/^0x[a-f0-9]{64}$/)
assert.match(d.recipient,/^0x[a-f0-9]{64}$/)
assert(BigInt(d.units)>0n && BigInt(d.units)<=(rolling?100000000000000n:10000000000n))
process.stdout.write([d.id.slice(2),d.recipient.slice(2),d.units].join(' '))
