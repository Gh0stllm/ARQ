// Offline validator entry point. Only the final, authenticated deposit ID reaches Rust.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {statSync, readFileSync} from 'node:fs';
import {verifyBundle,nativeCheck} from './offline.mjs';
import {checkpoint} from './finality.mjs';
import {verifyTenConfirmations} from './ten-confirmations.mjs';
import {checkPilotDeposit} from './pilot.mjs';

const [file, expectedDigest, enrolledEscrow, mode] = process.argv.slice(2);
assert.match(expectedDigest, /^[0-9a-f]{64}$/);
assert.match(enrolledEscrow, /^0x[0-9a-f]{40}$/);
const sizeLimit = 32 * 1024 * 1024;
assert(statSync(file).size <= sizeLimit, 'oversize bridge proof');
const bytes = readFileSync(file);
assert(bytes.length <= sizeLimit);
assert.equal(createHash('sha3-256').update(bytes).digest('hex'), expectedDigest, 'proof digest mismatch');
const bundle = JSON.parse(bytes.toString('utf8'));
// This pinned pilot epoch is deterministic when replayed after a restart.
const lastEligibleSlot = checkpoint.slot + 12 * 8192;
// Rust supplies the compiled escrow pin independently of the proof.
const instant = mode === '--instant';
assert(mode === undefined || instant);
const fast = instant || enrolledEscrow === '0xda369b5a2109441e9d74d9e909c65d0a661ee609';
if (instant) {
    assert(!['0xda369b5a2109441e9d74d9e909c65d0a661ee609','0xa3ef5fe23a59ffcff0deca6f89ae3403058c7f44','0x'+'00'.repeat(20)].includes(enrolledEscrow));
}
let deposit;
if (bundle.policy === 'robinhood-rpc-agreement-10-v1') {
    assert(Number.isSafeInteger(bundle.anchorHeight) && bundle.anchorHeight >= 10);
    const hash = readFileSync('/var/lib/arq-rh-anchors/' + bundle.anchorHeight, 'utf8').trim();
    assert.match(hash, /^0x[0-9a-f]{64}$/);
    deposit = verifyTenConfirmations(bundle.proof, {number:bundle.anchorHeight, hash}, enrolledEscrow);
    if (!fast) checkPilotDeposit(deposit);
} else {
    assert(!fast, 'ten Robinhood confirmations required');
    ({deposit} = await verifyBundle(bundle, lastEligibleSlot, enrolledEscrow, nativeCheck));
}
assert.match(deposit.id, /^0x[0-9a-f]{64}$/);
if (fast) {
    assert.match(deposit.recipient, /^0x[0-9a-fA-F]{64}$/);
    assert(BigInt(deposit.units) > 0n);
    process.stdout.write([deposit.id.slice(2),deposit.recipient.slice(2),deposit.units].join(' '));
} else {
    process.stdout.write(deposit.id.slice(2));
}
