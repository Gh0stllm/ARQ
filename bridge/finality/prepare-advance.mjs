// Produce the operator call only from a verified native burn for the enrolled escrow.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Contract, getAddress} from 'ethers';

const run = promisify(execFile);
const reserveAbi = [
    'function operator() view returns (address)',
    'function verifier() view returns (address)',
    'function consumed(bytes32) view returns (bool)',
    'function advances(bytes32) view returns (address recipient,uint128 units)',
    'function available() view returns (uint256)',
    'function advance(bytes32,address,uint128)'
];

export async function prepareAdvance({provider, escrow, verifier, operator, checkBurn, certificate}) {
    assert.equal((await provider.getNetwork()).chainId, 4663n);
    const box = new Contract(getAddress(escrow), reserveAbi, provider);
    const {stdout} = await run(checkBurn, [certificate, box.target], {timeout:30000, maxBuffer:4096});
    const {burnId, recipient, units} = JSON.parse(stdout);
    assert.match(burnId, /^0x[0-9a-f]{64}$/);
    const amount = BigInt(units);
    assert(amount > 0n && amount < (1n << 128n));
    const blockTag = await provider.getBlockNumber();
    const read = {blockTag};
    const [enrolled, sender, settled, prior, available] = await Promise.all([
        box.verifier(read), box.operator(read), box.consumed(burnId, read),
        box.advances(burnId, read), box.available(read)
    ]);
    assert.equal(enrolled, getAddress(verifier));
    assert.equal(sender, getAddress(operator));
    if (settled) return {status:'settled', burnId};
    if (prior.units > 0n) {
        assert.equal(prior.recipient, getAddress(recipient));
        assert.equal(prior.units, amount);
        return {status:'advanced', burnId};
    }
    if (amount * 1000000000n > available) return {status:'insufficient-liquidity', burnId};
    const args = [burnId, getAddress(recipient), amount];
    await box.advance.staticCall(...args, {from:sender, blockTag});
    return {status:'ready', burnId, recipient:getAddress(recipient), units,
        transaction:await box.advance.populateTransaction(...args)};
}

if (process.argv[1] && (await import('node:url')).pathToFileURL(process.argv[1]).href === import.meta.url) {
    const [escrow, verifier, operator, checkBurn, certificate] = process.argv.slice(2);
    assert(certificate, 'pass enrolled escrow, verifier, operator, native verifier path and certificate');
    const {JsonRpcProvider} = await import('ethers');
    const provider = new JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com');
    try {
        console.log(JSON.stringify(await prepareAdvance({provider, escrow, verifier, operator, checkBurn, certificate})));
    } finally {
        provider.destroy();
    }
}
