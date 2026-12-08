// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {MLDSA} from "./vendor/MLDSA.sol";

library FourShake {
    // Four independent SHAKE256(seed || ADRS || X) hashes. Each 96-byte
    // input plus SHAKE padding fits one rate block. MLDSA.keccakF stores
    // four independent 64-bit Keccak lanes in each 256-bit EVM word.
    function swap64(uint256 x) private pure returns(uint256) {
        x=((x&0x00ff00ff00ff00ff)<<8)|((x>>8)&0x00ff00ff00ff00ff);
        x=((x&0x0000ffff0000ffff)<<16)|((x>>16)&0x0000ffff0000ffff);
        return ((x&0xffffffff)<<32)|(x>>32);
    }
    function group(uint256 ws,bytes32 seed,bytes32[4] memory addresses,bytes32[4] memory values)
        internal pure returns(bytes32[4] memory result){
        uint256 broadcast=0x0000000000000001000000000000000100000000000000010000000000000001;
        for(uint256 i;i<4;++i){
            uint256 shift=192-64*i;
            uint256 common=swap64(uint64(uint256(seed)>>shift))*broadcast;
            uint256 a;uint256 v;
            for(uint256 j;j<4;++j){
                a|=swap64(uint64(uint256(addresses[j])>>shift))<<(64*j);
                v|=swap64(uint64(uint256(values[j])>>shift))<<(64*j);
            }
            assembly ("memory-safe"){
                let p:=add(ws,shl(5,i))
                mstore(p,common) mstore(add(p,128),a) mstore(add(p,256),v)
            }
        }
        assembly ("memory-safe"){
            for {let p:=add(ws,384)} lt(p,add(ws,800)) {p:=add(p,32)} {mstore(p,0)}
            mstore(add(ws,384),mul(broadcast,31))
            mstore(add(ws,512),shl(63,broadcast))
        }
        MLDSA.keccakF(ws);
        for(uint256 i;i<4;++i){
            uint256 out;
            for(uint256 j;j<4;++j){
                uint256 lane;
                assembly ("memory-safe"){lane:=mload(add(ws,shl(5,j)))}
                out=(out<<64)|swap64(uint64(lane>>(64*i)));
            }
            result[i]=bytes32(out);
        }
    }
}
