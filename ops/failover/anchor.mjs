// Check a local snapshot against the pinned mainnet certificate before exporting it.
// The receiving arq-node also recomputes the state root when loading the snapshot.
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyEpochBlock,chain} from '../../evm/epoch-certificate.mjs'
const [snapshot,archive]=process.argv.slice(2)
const data=read(snapshot)
assert.equal(data.subarray(0,15).toString(),'ARQ_LOCAL_DB_V1')
assert.equal(data.subarray(15,47).toString('hex'),chain)
const height=Number(data.readBigUInt64LE(47))
const keys={
 legacy:read(new URL('../../bridge/burn-verifier/src/voting-roster.bin',import.meta.url)),
 category:read(new URL('../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))
}
const {root,strong,legacy}=verifyEpochBlock(read(archive),height,keys)
assert.equal(data.subarray(-32).toString('hex'),root)
console.log(JSON.stringify({height,root,strong,legacy,sha256:createHash('sha256').update(data).digest('hex')}))
