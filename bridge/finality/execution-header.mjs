import assert from 'node:assert/strict'
import {encodeRlp,keccak256,toBeHex} from 'ethers'
export function encodeHeader(h){
    const q=x=>BigInt(x)===0n?'0x':toBeHex(BigInt(x));
    const fields=[h.parentHash,h.sha3Uncles,h.miner,h.stateRoot,h.transactionsRoot,h.receiptsRoot,h.logsBloom,
        q(h.difficulty),q(h.number),q(h.gasLimit),q(h.gasUsed),q(h.timestamp),h.extraData,h.mixHash,h.nonce];
    if(h.baseFeePerGas!=null)fields.push(q(h.baseFeePerGas));
    if(h.withdrawalsRoot!=null)fields.push(h.withdrawalsRoot);
    for(const k of ['blobGasUsed','excessBlobGas'])if(h[k]!=null)fields.push(q(h[k]));
    for(const k of ['parentBeaconBlockRoot','requestsHash','blockAccessListHash'])if(h[k]!=null)fields.push(h[k]);
    const wire=encodeRlp(fields);assert.equal(keccak256(wire),h.hash);return wire;
}

