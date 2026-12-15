import assert from 'node:assert/strict';
export {nativeCheck} from './native-check.mjs';
import {keccak256} from 'ethers';
import {finalizedExecution, assertionReceiptsRoot, ancestralReceiptsRoot} from './finality.mjs';
import {checkPilotDeposit} from './pilot.mjs';

// Each validator can repeat the full proof from the same evidence. The expected
// escrow and upper slot bound are inputs of the verifier, outside the bundle.
export async function verifyBundle(bundle, currentSlot, escrow, checkNative) {
    const {ethereum, assertion, deposit} = bundle;
    const {bootstrap, committeeUpdates, finality, number, header, witness, headers} = ethereum;
    const finalized = await finalizedExecution(bootstrap, committeeUpdates, finality, currentSlot);
    assert.equal(keccak256(header), assertion.ethereum_block, 'wrong Ethereum assertion block');
    let root;
    if (witness || number === finalized.blockNumber) {
        root = await assertionReceiptsRoot(finalized, number, header, witness?.accountProof, witness?.storageProof[0].proof);
    } else {
        assert.equal(headers.at(-1), header, 'wrong final ancestry header');
        root = ancestralReceiptsRoot(finalized, number, headers);
    }
    const rollup = checkNative('check_rollup', [root], assertion.proof);
    const result = {finalized, ...rollup};
    if (escrow !== undefined) {
        assert.match(escrow, /^0x[0-9a-fA-F]{40}$/);
        assert(deposit, 'missing deposit proof');
        result.deposit = checkNative('check_receipt', [rollup.robinhood_receipts_root, escrow], deposit);
        checkPilotDeposit(result.deposit);
    }
    return result;
}

