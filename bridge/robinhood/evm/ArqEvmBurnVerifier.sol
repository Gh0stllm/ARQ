// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {ArqMl} from "./ArqMl.sol";
import {Shake256s} from "./Shake256s.sol";
import {ArqSha3} from "./ArqSha3.sol";
import {MainnetKeys} from "./MainnetKeys.sol";

contract ArqEvmBurnVerifier {
    bytes32 constant CHAIN=0x72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f;
    bytes32 constant SET=0x7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f;
    bytes32 constant ROSTER=0xf14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a;
    address constant TOKEN=address(bytes20(hex"2eb2849cde7957b86d0dfd4b59e450a9f9d15559"));
    ArqMl public immutable ml;
    Shake256s public immutable slh;
    struct Votes {uint8 legacy; uint8 category5;}
    mapping(bytes32=>Votes) public votes;

    constructor(){ml=new ArqMl();slh=new Shake256s();}

    function statementKey(bytes calldata statement) private pure returns(bytes32){
        require(statement.length==202 && bytes17(statement[:17])==bytes17("ARQ_CAT5_BLOCK_V1") &&
            bytes32(statement[17:49])==CHAIN && bytes32(statement[49:81])==ROSTER &&
            statement[201]==0x01,"invalid successful mainnet statement");
        return keccak256(statement);
    }
    function wordLE(bytes calldata data) private pure returns(uint128 n){
        for(uint256 i=data.length;i>0;--i)n=(n<<8)|uint8(data[i-1]);
    }
    function record(bytes calldata statement,uint8 seat,bool category5,bytes calldata pk,bytes calldata signature) external {
        bytes32 key=statementKey(statement);
        require(seat<4 && wordLE(statement[81:89])>=4);
        uint8 bit=uint8(1<<seat);
        Votes storage v=votes[key];
        require((bit & (category5?v.category5:v.legacy))==0);
        require(keccak256(pk)==MainnetKeys.mlKey(seat,category5));
        bytes memory message;
        if(category5) message=abi.encodePacked(statement,seat);
        else{
            bytes32 blockId=ArqSha3.digest(abi.encodePacked("ARQ_LOCAL_BLOCK_V1",SET,statement[97:193]));
            // phase = Precommit, little-endian seat u16, Option<block> = Some.
            message=abi.encodePacked("ARQ_VOTE_V1",CHAIN,SET,statement[81:97],uint8(2),seat,hex"0001",blockId);
        }
        require(ml.verify(category5,pk,message,signature),"ML signature");
        if(category5)v.category5|=bit;else v.legacy|=bit;
    }
    function three(uint8 m) private pure returns(bool){
        return m==7||m==11||m==13||m==14||m==15;
    }
    function certified(bytes calldata statement) public view returns(bool){
        Votes memory v=votes[statementKey(statement)];
        if(!three(v.legacy)||!three(v.category5))return false;
        uint8 both;
        for(uint8 seat;seat<4;++seat){
            uint8 bit=uint8(1<<seat);
            if((v.category5 & bit)==0)continue;
            (bytes32 seed,bytes32 root)=MainnetKeys.slhKey(seat);
            bytes32 id=keccak256(abi.encode(seed,root,abi.encodePacked(statement,seat)));
            if(slh.verified(id))both|=bit;
        }
        return three(both);
    }
    /// The pilot accepts canonical ML-DSA-65 spending envelopes. The validated
    /// statement signs the hash of the entire wire, including the spending signature.
    function verify(bytes calldata proof,bytes32 chain,uint256 returnChain,address box,address token)
        external view returns(bytes32 burnId,address recipient,uint128 units){
        require(block.chainid==4663 && returnChain==4663 && chain==CHAIN && token==TOKEN && msg.sender==box);
        // Fixed widths avoid ambiguous encodings: statement || ML65 burn envelope.
        require(proof.length==202+171+1+3309);
        bytes calldata st=proof[:202];
        bytes calldata wire=proof[202:];
        require(bytes2(wire[:2])==0x0100 && bytes32(wire[2:34])==CHAIN && wire[114]==0x0a &&
            address(bytes20(wire[115:135]))==box && wire[171]==0x01,"wrong burn route");
        recipient=address(bytes20(wire[135:155])); units=wordLE(wire[155:171]);
        require(recipient!=address(0) && units!=0 && certified(st),"uncertified burn");
        burnId=ArqSha3.digest(wire);
        require(burnId==bytes32(st[129:161]),"wrong transaction");
    }
}
