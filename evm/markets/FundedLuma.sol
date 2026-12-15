// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

// ARQ's read-only native policy check. A missing precompile, a
// standard account, or an invalid result must never authorize an action.
abstract contract Protected {
    address private constant POLICY = address(uint160(0x0041525101000000000000000000000000000000fb));
    function _requireProtected(address who) internal view {
        require(block.chainid == 0x41525101 && who != address(0), "ARQ only");
        (bool ok, bytes memory data) = POLICY.staticcall{gas:5000}(abi.encode(who));
        require(ok && data.length == 32 && abi.decode(data,(uint256)) == 1, "protected only");
    }
}

interface OriginalMarket {
    function reserve() external view returns (uint256);
    function balanceOf(address who) external view returns (uint256);
    function symbol() external view returns (string memory);
}

// Independent fixed-supply LUMA market. The constructor seeds the reserve
// atomically. No LP shares, virtual offset, owner, mint or withdrawal method.
contract FundedLuma is Protected {
    bytes32 private constant ORIGINAL_HASH = 0xa75f84f632eaab2726e6ed1b40c779496fe15e5feffb628a3f04141f4fc3fa3e;
    uint256 private constant SCALE = 1e9;
    address public predecessor;
    uint256 public initialReserve;
    event Seeded(address indexed provider,address indexed previous,uint256 amount);
    uint256 public constant totalSupply = 1_000_000_000 * SCALE;
    uint8 public constant decimals = 9;
    string public name;
    string public symbol;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public reserve; // actual nano-wGH0ST, excludes forced transfers
    bool private busy;
    event Transfer(address indexed from,address indexed to,uint256 value);
    event Approval(address indexed owner,address indexed spender,uint256 value);
    event Trade(address indexed trader,bool buy,uint256 amountIn,uint256 amountOut,uint256 reserveAfter,uint256 inventoryAfter);

    constructor(OriginalMarket previous,uint256 seed,uint256 deadline) payable {
        _requireProtected(msg.sender);
        require(block.number<=deadline && deadline<=block.number+60,"expired");
        require(address(previous).codehash==ORIGINAL_HASH,"wrong predecessor");
        require(keccak256(bytes(previous.symbol()))==keccak256("LUMA"),"wrong symbol");
        require(previous.reserve()==0 && previous.balanceOf(address(previous))==totalSupply,"original market active");
        require(seed==10_000*SCALE && msg.value==seed*SCALE,"seed");
        name="Luma";
        symbol="LUMA";
        predecessor=address(previous);
        initialReserve=reserve=seed;
        balanceOf[address(this)]=totalSupply;
        emit Transfer(address(0),address(this),totalSupply);
        emit Seeded(msg.sender,address(previous),seed);
    }
    modifier guarded() {
        require(!busy, "busy");
        _requireProtected(msg.sender);
        busy=true;
        _;
        busy=false;
    }
    function _move(address from,address to,uint256 amount) private {
        balanceOf[from]-=amount;
        balanceOf[to]+=amount;
        emit Transfer(from,to,amount);
    }
    function transfer(address to,uint256 amount) external guarded returns(bool) {
        _requireProtected(to);
        _move(msg.sender,to,amount);
        return true;
    }
    function approve(address spender,uint256 amount) external guarded returns(bool) {
        if(amount!=0){
            _requireProtected(spender);
            require(allowance[msg.sender][spender]==0 && amount<=totalSupply,"clear allowance");
        }
        allowance[msg.sender][spender]=amount;
        emit Approval(msg.sender,spender,amount);
        return true;
    }
    function transferFrom(address from,address to,uint256 amount) external guarded returns(bool) {
        _requireProtected(from);
        _requireProtected(to);
        allowance[from][msg.sender]-=amount;
        emit Approval(from,msg.sender,allowance[from][msg.sender]);
        _move(from,to,amount);
        return true;
    }
    // Both input and output use nine ledger decimals. Only msg.value uses 18.
    function quote(bool buying,uint256 amount) public view returns(uint256 out) {
        uint256 x=reserve;
        uint256 y=balanceOf[address(this)];
        require(amount>0 && (buying || amount<=totalSupply-y), "amount");
        uint256 adjusted=amount*997;
        out=buying ? y*adjusted/(x*1000+adjusted) : x*adjusted/(y*1000+adjusted);
        require(out!=0 && out<(buying ? y : x), "liquidity");
    }
    function _fill(bool buying,uint256 amount,uint256 minimum,uint256 deadline) private view returns(uint256 out){
        require(block.number<=deadline && deadline<=block.number+60 && minimum!=0, "terms");
        out=quote(buying,amount);
        require(out>=minimum,"slippage");
    }
    function buy(uint256 minimum,uint256 deadline) external payable guarded returns(uint256 out){
        require(msg.value%SCALE==0,"precision");
        uint256 amount=msg.value/SCALE;
        out=_fill(true,amount,minimum,deadline);
        reserve+=amount;
        _move(address(this),msg.sender,out);
        emit Trade(msg.sender,true,amount,out,reserve,balanceOf[address(this)]);
    }
    function sell(uint256 amount,uint256 minimum,uint256 deadline) external guarded returns(uint256 out){
        out=_fill(false,amount,minimum,deadline);
        _move(msg.sender,address(this),amount);
        reserve-=out;
        (bool ok,)=payable(msg.sender).call{value:out*SCALE}("");
        require(ok,"payment");
        emit Trade(msg.sender,false,amount,out,reserve,balanceOf[address(this)]);
    }
}
