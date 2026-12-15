import assert from 'node:assert/strict';
import {decodeRlp,keccak256} from 'ethers';
import {nativeCheck} from './native-check.mjs';

export function verifyTenConfirmations({headers,receipt},trustedHead,escrow){
    assert.equal(headers.length,11,'require ten successor blocks');
    let expected=trustedHead.hash;
    for(const [i,wire] of headers.entries()){
        assert.equal(keccak256(wire),expected,'header hash mismatch');
        const fields=decodeRlp(wire);
        assert(Array.isArray(fields) && fields.length>=15 && fields.length<=24);
        assert.equal(BigInt(fields[8]),BigInt(trustedHead.number)-BigInt(i));
        expected=fields[0];
        if(i===10)return nativeCheck('check_receipt',[fields[5],escrow],receipt);
    }
}
