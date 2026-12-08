import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {finalizedExecution, ancestralReceiptsRoot} from './finality.mjs';
import {checkPilotDeposit} from './pilot.mjs';

const proof = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/ethereum-finality.json.gz', import.meta.url))));
const slot = Number(proof.finality.data.signature_slot);
const validate = (bootstrap, finality) => finalizedExecution(bootstrap, proof.committeeUpdates, finality, slot);
const change = hex => hex.slice(0, -1) + (hex.endsWith('0') ? '1' : '0');

test('authenticated Ethereum finality and ancestry for historical Robinhood assertion', async () => {
    const header = await validate(proof.bootstrap, proof.finality);
    assert.equal(header.blockHash, '0x54a88be3da6f758bf8ee692eb6213a7e4add79d17891aaf9a35c2423b050ac5d');
    assert.equal(header.participants, 503);
    assert.equal(ancestralReceiptsRoot(header, proof.number, proof.headers), proof.ethRoot);
    const headers = [...proof.headers];
    headers[2] = change(headers[2]);
    assert.throws(() => ancestralReceiptsRoot(header, proof.number, headers), /ancestry mismatch/);
});

test('rejects altered sync signature, finalized execution header, and bootstrap', async () => {
    const update = structuredClone(proof.finality);
    const agg = update.data.sync_aggregate;
    agg.sync_committee_signature = change(agg.sync_committee_signature);
    await assert.rejects(validate(proof.bootstrap, update));
    const altered = structuredClone(proof.finality);
    const execution = altered.data.finalized_header.execution;
    execution.receipts_root = change(execution.receipts_root);
    await assert.rejects(validate(proof.bootstrap, altered));
    const bootstrap = structuredClone(proof.bootstrap);
    bootstrap.data.header.beacon.state_root = change(bootstrap.data.header.beacon.state_root);
    await assert.rejects(validate(bootstrap, proof.finality));
});

test('pilot admission binds the exact paying wallet, receiving wallet and amount', () => {
    const deposit = {
        payer: '0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6',
        recipient: '0x609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73',
        units: '1000000000000000',
    };
    checkPilotDeposit(deposit);
    for (const field of ['payer', 'recipient', 'units']) {
        assert.throws(() => checkPilotDeposit({...deposit, [field]: change(deposit[field])}));
    }
});

test('offline Ethereum-to-Robinhood proof derives its own receipt root', async () => {
    const {verifyBundle, nativeCheck} = await import('./offline.mjs');
    const assertion = JSON.parse(readFileSync(new URL('../native/tests/fixtures/confirmed-assertion.json',import.meta.url)));
    const bundle = {ethereum:proof, assertion};
    const verified = await verifyBundle(bundle, slot, undefined, nativeCheck);
    assert.equal(verified.robinhood_receipts_root, '0xcef5e67198225a91e036f1a8129d5198898ec0188ff9d90e43894d30d722de31');
    await assert.rejects(verifyBundle(bundle,slot,'0x'+'12'.repeat(20),nativeCheck), /missing deposit proof/);
    const different = {...assertion,ethereum_block:change(assertion.ethereum_block)};
    await assert.rejects(verifyBundle({...bundle,assertion:different},slot,undefined,nativeCheck),/wrong Ethereum assertion block/);
});
