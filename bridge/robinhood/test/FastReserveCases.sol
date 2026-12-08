// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;
import "../Gh0stFastLockbox.sol";
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract ReserveTestToken is ERC20 {
    constructor() ERC20("Test GH0ST","GH0ST") {}
    function mint(address to,uint256 amount) external { _mint(to,amount); }
}

contract ReserveFixtureVerifier is IArqBurnVerifier {
    mapping(bytes32 => address) public authorizedBox;
    function authorize(bytes calldata proof,address box) external { authorizedBox[keccak256(proof)] = box; }
    function verify(bytes calldata proof,bytes32 arq,uint256 network,address box,address token)
        external view returns(bytes32,address,uint128) {
        require(arq==0x72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f &&
            network==4663 && box==msg.sender && token==address(bytes20(hex"2eb2849cde7957b86d0dfd4b59e450a9f9d15559")));
        require(authorizedBox[keccak256(proof)]==box);
        return abi.decode(proof,(bytes32,address,uint128));
    }
}

contract OtherCaller {
    function tryCall(address box,bytes calldata data) external returns(bool) {
        (bool ok,) = box.call(data); return ok;
    }
}

contract FastReserveCases {
    Gh0stFastLockbox public immutable box;
    ReserveTestToken immutable token;
    ReserveFixtureVerifier immutable verifier;
    OtherCaller immutable other;
    uint256 constant CAP=8_000_000 ether;
    uint256 constant SCALE=1e9;
    uint256 public completed;
    constructor() {
        verifier=new ReserveFixtureVerifier();
        box=new Gh0stFastLockbox(verifier,address(this),address(this));
        token=ReserveTestToken(address(box.TOKEN()));
        other=new OtherCaller();
        token.mint(address(this),CAP);
        token.approve(address(box),type(uint256).max);
        box.fund(CAP);
    }
    function mustFail(bytes memory data) private {
        (bool ok,)=address(box).call(data); require(!ok,"unexpected success");
    }
    function run(uint256 seed) external {
        bytes32 id=keccak256(abi.encode(seed,completed));
        address recipient=address(uint160(uint256(id)));
        uint256 scenario=completed++ % 10;
        uint128 units=scenario==3?uint128(CAP/SCALE):uint128(uint256(id)%(CAP/SCALE-1)+1);
        if(scenario==4) units=1;
        uint256 amount=uint256(units)*SCALE;
        token.mint(address(this),amount);
        box.deposit(amount,id);
        bytes memory proof=abi.encode(id,recipient,units);
        bytes memory pay=abi.encodeCall(box.advance,(id,recipient,units));
        bytes memory settle=abi.encodeCall(box.release,(proof));
        uint256 start=token.balanceOf(recipient);
        mustFail(settle);
        verifier.authorize(proof,address(box));
        if(scenario==1) {
            box.release(proof); mustFail(pay);
        } else if(scenario==2 || scenario==5) {
            address early=scenario==2?address(other):recipient;
            uint128 earlyUnits=scenario==5?units+1:units;
            box.advance(id,early,earlyUnits);
            box.release(proof);
            if(early==recipient)start+=uint256(earlyUnits)*SCALE;
            uint256 loss=uint256(earlyUnits)*SCALE;
            require(box.available()==CAP-loss,"loss charged to wrong balance");
            token.mint(address(this),loss); box.fund(loss);
        } else {
            if(scenario==6) {
                require(!other.tryCall(address(box),pay));
                require(!other.tryCall(address(box),abi.encodeCall(box.withdrawLiquidity,(amount))));
            }
            if(scenario==7) {
                mustFail(abi.encodeCall(box.advance,(id,address(0),units)));
                mustFail(abi.encodeCall(box.advance,(id,address(box),units)));
                mustFail(abi.encodeCall(box.advance,(bytes32(0),recipient,units)));
            }
            if(scenario==8) {
                box.withdrawLiquidity(amount); mustFail(abi.encodeCall(box.advance,(id,recipient,uint128(CAP/SCALE))));
                box.fund(amount);
            }
            box.advance(id,recipient,units);
            require(token.balanceOf(recipient)==start+amount && box.reserve()==amount);
            require(box.available()==CAP-amount && box.outstanding()==amount);
            mustFail(pay);
            mustFail(abi.encodeCall(box.fund,(1)));
            if(scenario==3)mustFail(abi.encodeCall(box.advance,(~id,recipient,1)));
            if(scenario==9)mustFail(abi.encodeCall(box.release,(abi.encode(id,recipient,units+1))));
            box.release(proof);
        }
        mustFail(pay); mustFail(settle);
        require(box.consumed(id) && token.balanceOf(recipient)==start+amount);
        require(box.available()==CAP && box.reserve()==0 && box.outstanding()==0);
        require(token.balanceOf(address(box))==CAP,"backing mismatch");
    }
}
