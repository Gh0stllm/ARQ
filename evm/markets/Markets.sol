// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

// ARQ's proposed read-only native policy check. A missing precompile, a
// standard account, or an invalid result must never authorize an action.
abstract contract Protected {
    address private constant POLICY = address(uint160(0x0041525101000000000000000000000000000000fb));
    function _requireProtected(address who) internal view {
        require(block.chainid == 0x41525101 && who != address(0), "ARQ only");
        (bool ok, bytes memory data) = POLICY.staticcall{gas:5000}(abi.encode(who));
        require(ok && data.length == 32 && abi.decode(data,(uint256)) == 1, "protected only");
    }
}

// Each launch owns its own inventory. No shared reserves, mint controls,
// external token calls, delegated swaps, upgrades or liquidity withdrawals.
contract Market is Protected {
    uint256 private constant SCALE = 1e9;
    uint256 public constant MAX_RESERVE = 10 * SCALE; // limited first release
    uint256 public constant VIRTUAL = 1000 * SCALE; // price offset, never deposited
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

    constructor(string memory title,string memory ticker) {
        name=title;
        symbol=ticker;
        balanceOf[address(this)]=totalSupply;
        emit Transfer(address(0),address(this),totalSupply);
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
        uint256 x=VIRTUAL+reserve;
        uint256 y=balanceOf[address(this)];
        require(amount>0 && amount <= (buying ? MAX_RESERVE-reserve : totalSupply-y), "amount");
        uint256 adjusted=amount*997;
        out=buying ? y*adjusted/(x*1000+adjusted) : x*adjusted/(y*1000+adjusted);
        require(out!=0 && (buying || out<=reserve), "liquidity");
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

contract Launchpad is Protected {
    uint256 public constant MAX_MARKETS=8;
    mapping(bytes32=>address) public marketOf;
    address[] public markets;
    event Launched(address indexed creator,address indexed market,string name,string symbol);
    constructor(){ _requireProtected(msg.sender); }
    function count() external view returns(uint256){ return markets.length; }
    function launch(string calldata title,string calldata ticker,uint256 deadline) external returns(address market){
        _requireProtected(msg.sender);
        require(block.number<=deadline && deadline<=block.number+60,"expired");
        require(markets.length<MAX_MARKETS,"pilot full");
        bytes memory t=bytes(ticker);
        bytes memory n=bytes(title);
        require(t.length>=3 && t.length<=8 && n.length>=1 && n.length<=32,"length");
        for(uint256 i=0;i<t.length;i++){
            uint8 c=uint8(t[i]);
            require((c>=65 && c<=90)||(i!=0 && c>=48 && c<=57),"symbol");
        }
        for(uint256 i=0;i<n.length;i++){
            uint8 c=uint8(n[i]);
            require((c>=65 && c<=90)||(c>=97 && c<=122)||(c>=48 && c<=57)||
                (c==32 && i!=0 && i+1<n.length && n[i-1]!=0x20),"name");
        }
        bytes32 id=keccak256(t);
        require(id!=keccak256("ARQ") && id!=keccak256("GH0ST") && id!=keccak256("WGH0ST"),"reserved");
        require(marketOf[id]==address(0),"taken");
        market=address(new Market(title,ticker));
        marketOf[id]=market;
        markets.push(market);
        emit Launched(msg.sender,market,title,ticker);
    }
}
