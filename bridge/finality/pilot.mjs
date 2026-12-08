import assert from 'node:assert/strict';

const payer = '0x8d6b11cfdf079e27c17e05cb7ea81235887691c6';
const recipient = '0x609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73';
const units = String(1_000_000n * 10n ** 9n);

export function checkPilotDeposit(deposit) {
    assert.equal(deposit.payer.toLowerCase(), payer, 'unexpected Robinhood payer');
    assert.equal(deposit.recipient.toLowerCase(), recipient, 'unexpected ARQ recipient');
    assert.equal(deposit.units, units, 'unexpected wGH0ST amount');
}
