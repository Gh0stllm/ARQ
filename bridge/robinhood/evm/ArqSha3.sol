// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {MLDSA} from "./vendor/MLDSA.sol";

library ArqSha3 {
    // ARQ uses NIST SHA3-256, whose suffix differs from the EVM KECCAK256 opcode.
    function digest(bytes memory input) internal pure returns(bytes32 result){
        uint256 ws=MLDSA.newKeccakWorkspace();
        uint256 blocks=input.length/136+1;
        bytes memory padded=new bytes(blocks*136);
        assembly ("memory-safe"){mcopy(add(padded,32),add(input,32),mload(input))}
        padded[input.length]=0x06;
        padded[padded.length-1]|=0x80;
        for(uint256 off;off<padded.length;off+=136){
            for(uint256 i;i<17;++i){
                uint256 lane;
                for(uint256 j;j<8;++j)lane|=uint256(uint8(padded[off+8*i+j]))<<(8*j);
                assembly ("memory-safe"){let p:=add(ws,shl(5,i)) mstore(p,xor(mload(p),lane))}
            }
            MLDSA.keccakF(ws);
        }
        (result,)=MLDSA.squeezeWords(ws);
    }
}
