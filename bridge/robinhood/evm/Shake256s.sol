// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {MLDSA} from "./vendor/MLDSA.sol";

import {FourShake} from "./FourShake.sol";

/// FIPS 205 pure SLH-DSA-SHAKE-256s. Each caller pays for and controls its
/// own partial computation. Only a complete path to the supplied PK.root
/// publishes a verification result. The caller of verified() must pin PK and M.
contract Shake256s {
    uint256 private constant FORS_TREES = 22;
    uint256 private constant WOTS_LEN = 67;
    bytes private constant CTX = "ARQ_CAT5_BLOCK_V1";
    enum Phase { None, Fors, Wots, Auth }
    struct Session {
        bytes32 seed;
        bytes32 publicRoot;
        bytes32 messageId;
        bytes32 digest0;
        bytes32 digest1;
        bytes32 node;
        uint64 tree;
        uint128 wotsDone;
        uint16 checksum;
        uint8 leaf;
        uint8 layer;
        uint8 cursor;
        Phase phase;
        bytes32[67] endpoints;
    }
    mapping(address => Session) private sessions;
    mapping(bytes32 => bool) public verified;

    function proofId(bytes32 seed, bytes32 publicRoot, bytes memory message) public pure returns (bytes32) {
        return keccak256(abi.encode(seed, publicRoot, message));
    }

    function xof(uint256 ws, bytes memory input) private pure returns (bytes32,bytes32) {
        uint256 ptr;
        assembly ("memory-safe") { ptr := add(input,32) }
        return MLDSA.shake256To64(ws,ptr,input.length);
    }
    function hashNode(uint256 ws, bytes memory input) private pure returns (bytes32 result) {
        (result,) = xof(ws,input);
    }
    function adrs(uint256 layer,uint256 tree,uint256 typ,uint256 pair,uint256 height,uint256 index)
        private pure returns(bytes32) {
        return bytes32((layer<<224)|(tree<<128)|(typ<<96)|(pair<<64)|(height<<32)|index);
    }

    function begin(bytes32 seed, bytes32 publicRoot, bytes calldata message, bytes32 randomness) external {
        require(message.length <= 256);
        Session storage s=sessions[msg.sender];
        s.seed=seed; s.publicRoot=publicRoot; s.messageId=proofId(seed,publicRoot,message);
        (s.digest0,s.digest1)=xof(MLDSA.newKeccakWorkspace(),
            abi.encodePacked(randomness,seed,publicRoot,bytes1(0),uint8(CTX.length),CTX,message));
        // md is 39 bytes, followed by the 56-bit tree and 8-bit leaf.
        s.tree=uint56(uint256(s.digest1)>>144);
        s.leaf=uint8(s.digest1[14]);
        s.layer=0; s.cursor=0; s.phase=Phase.Fors;
    }

    function walk(uint256 ws,bytes32 seed,uint256 base,uint256 index,bytes32 node,bytes32[] calldata path)
        private pure returns (bytes32) {
        for(uint256 j; j<path.length; ++j) {
            bytes32 a=bytes32(base|((j+1)<<32)|(index>>1));
            node = index&1==0 ? hashNode(ws,abi.encodePacked(seed,a,node,path[j]))
                              : hashNode(ws,abi.encodePacked(seed,a,path[j],node));
            index >>= 1;
        }
        return node;
    }
    function compressEndpoints(Session storage s,uint256 ws,bytes32 a,uint256 count) private view returns(bytes32) {
        bytes memory input=new bytes((count+2)*32);
        bytes32 seed=s.seed;
        assembly ("memory-safe") {mstore(add(input,32),seed) mstore(add(input,64),a)}
        for(uint256 i;i<count;++i) {
            bytes32 v=s.endpoints[i];
            assembly ("memory-safe") {mstore(add(add(input,96),mul(i,32)),v)}
        }
        return hashNode(ws,input);
    }

    function startLayer(Session storage s,bytes32 node) private {
        uint16 sum;
        for(uint256 i;i<32;++i) {
            uint8 b=uint8(node[i]); sum+=uint16(30-(b>>4)-(b&15));
        }
        s.node=node; s.checksum=sum; s.wotsDone=0; s.cursor=0; s.phase=Phase.Wots;
    }

    /// Each FORS witness is a secret-key element followed by fourteen siblings.
    function fors(bytes32[] calldata words) external {
        Session storage s=sessions[msg.sender];
        uint256 count=words.length/15;
        require(s.phase==Phase.Fors && count>0 && words.length==count*15 && s.cursor+count<=FORS_TREES);
        uint256 ws=MLDSA.newKeccakWorkspace();
        bytes memory digest=abi.encodePacked(s.digest0,s.digest1);
        uint256 base=uint256(adrs(0,s.tree,3,s.leaf,0,0));
        for(uint256 i;i<count;++i) {
            uint256 k=s.cursor;
            uint256 bit=k*14; uint256 value;
            assembly ("memory-safe") { value:=and(0x3fff,shr(sub(242,and(bit,7)),mload(add(add(digest,32),shr(3,bit))))) }
            uint256 index=(k<<14)|value;
            bytes32 leaf=hashNode(ws,abi.encodePacked(s.seed,bytes32(base|index),words[15*i]));
            s.endpoints[k]=walk(ws,s.seed,base,index,leaf,words[15*i+1:15*(i+1)]);
            ++s.cursor;
        }
        if(s.cursor==FORS_TREES) startLayer(s,compressEndpoints(s,ws,adrs(0,s.tree,4,s.leaf,0,0),FORS_TREES));
    }
    function wotsMessage(address worker) external view returns(bytes32){
        require(sessions[worker].phase==Phase.Wots);
        return sessions[worker].node;
    }
    function wots(uint8[] calldata indices,bytes32[] calldata elements) external {
        Session storage s=sessions[msg.sender];
        require(s.phase==Phase.Wots && elements.length>0 && elements.length==indices.length && s.cursor+elements.length<=WOTS_LEN);
        uint256 ws=MLDSA.newKeccakWorkspace();
        uint256 base=uint256(adrs(s.layer,s.tree,0,s.leaf,0,0));
        uint128 done=s.wotsDone;
        for(uint256 offset;offset<indices.length;offset+=4){
            bytes32[4] memory values; bytes32[4] memory addresses; uint256[4] memory digits;
            uint256 lanes=indices.length-offset; if(lanes>4)lanes=4;
            uint256 steps;
            for(uint256 j;j<lanes;++j){
                uint256 k=indices[offset+j];require(k<WOTS_LEN);
                uint128 bit=uint128(1)<<uint8(k);require((done&bit)==0);done|=bit;
                uint256 digit=k<64?((uint256(s.node)>>(4*(63-k)))&15):(uint256(s.checksum)>>(4*(66-k)))&15;
                digits[j]=digit; values[j]=elements[offset+j];
                if(15-digit>steps)steps=15-digit;
            }
            for(uint256 step;step<steps;++step){
                for(uint256 j;j<lanes;++j) addresses[j]=bytes32(base|(uint256(indices[offset+j])<<32)|(digits[j]+step));
                bytes32[4] memory next=FourShake.group(ws,s.seed,addresses,values);
                for(uint256 j;j<lanes;++j)if(digits[j]+step<15)values[j]=next[j];
            }
            for(uint256 j;j<lanes;++j)s.endpoints[indices[offset+j]]=values[j];
        }
        s.wotsDone=done;s.cursor+=uint8(indices.length);
        if(s.cursor==WOTS_LEN) {
            s.node=compressEndpoints(s,ws,adrs(s.layer,s.tree,1,s.leaf,0,0),WOTS_LEN);
            s.phase=Phase.Auth;
        }
    }
    function auth(bytes32[] calldata siblings) external {
        Session storage s=sessions[msg.sender];
        require(s.phase==Phase.Auth && siblings.length==8);
        bytes32 root=walk(MLDSA.newKeccakWorkspace(),s.seed,uint256(adrs(s.layer,s.tree,2,0,0,0)),s.leaf,s.node,siblings);
        if(s.layer==7) {
            require(root==s.publicRoot,"SLH root mismatch");
            verified[s.messageId]=true; s.phase=Phase.None;
        } else {
            ++s.layer; s.leaf=uint8(s.tree); s.tree>>=8; startLayer(s,root);
        }
    }
}
