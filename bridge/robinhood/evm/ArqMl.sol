// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {MLDSA} from "./vendor/MLDSA.sol";
import {ML_DSA_65, ML_DSA_87} from "./vendor/IMLDSAVerifier.sol";

contract ArqMl {
    function verify(bool category5, bytes calldata pk, bytes calldata message, bytes calldata sig)
        external view returns(bool) {
        return MLDSA.verifyWithContext(category5 ? ML_DSA_87 : ML_DSA_65, pk,
            category5 ? bytes("ARQ_CAT5_BLOCK_V1") : bytes("ARQ_VOTE_V1"),message,sig);
    }
}
