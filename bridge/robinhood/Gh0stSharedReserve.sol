// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;
import {Gh0stLockbox,IArqBurnVerifier} from "./Gh0stLockbox.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// Candidate only. Operator signatures authorize a treasury advance, never a burn
/// or release of user backing. Each enrolled escrow checks its own final proof.
contract Gh0stSharedReserve is ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;
    IERC20 public constant TOKEN=IERC20(address(bytes20(hex"2eb2849cde7957b86d0dfd4b59e450a9f9d15559")));
    uint256 public constant CAP=8_000_000 ether;
    bytes32 constant TYPEHASH=keccak256("Advance(address box,bytes32 burnId,address recipient,uint128 units,uint64 deadline,uint64 epoch)");
    address public immutable treasury;
    mapping(address=>bool) public operator;
    uint256 public available;
    uint256 public outstanding;
    struct Route {uint256 limit; uint256 used; uint64 epoch; bool enrolled;}
    struct Payment {address box; address recipient; uint128 units;}
    mapping(address=>Route) public routes;
    mapping(bytes32=>Payment) public payments;
    mapping(bytes32=>bool) public spent;
    event RouteLimit(address indexed box,uint256 limit,uint64 epoch);
    event Advanced(address indexed box,bytes32 indexed burnId,address indexed recipient,uint128 units);
    event Resolved(address indexed box,bytes32 indexed burnId,bool reimbursed);
    modifier onlyTreasury(){require(msg.sender==treasury,"treasury");_;}
    constructor(address owner,address[3] memory keys) EIP712("GH0ST reserve","1") {
        require(block.chainid==4663 && owner!=address(0) && address(TOKEN).code.length>0,"network");
        treasury=owner;
        for(uint256 i;i<3;++i){
            require(keys[i]!=address(0)&&!operator[keys[i]],"operator");
            operator[keys[i]]=true;
        }
    }
    function configure(address box,uint256 limit) external onlyTreasury nonReentrant {
        require(limit<=CAP && address(Gh0stPooledLockbox(box).pool())==address(this),"route");
        Route storage r=routes[box];
        r.limit=limit;
        r.enrolled=true;
        emit RouteLimit(box,limit,++r.epoch);
    }
    function fund(uint256 amount) external onlyTreasury nonReentrant {
        require(amount>0 && amount<=CAP-available-outstanding,"cap");
        collect(treasury,amount);
        available+=amount;
    }
    function withdrawLiquidity(uint256 amount) external onlyTreasury nonReentrant {
        require(amount>0 && amount<=available,"liquidity");
        available-=amount;
        sendExact(treasury,amount);
    }
    function collect(address from,uint256 amount) private {
        uint256 old=TOKEN.balanceOf(address(this));
        TOKEN.safeTransferFrom(from,address(this),amount);
        require(TOKEN.balanceOf(address(this))==old+amount,"inexact deposit");
    }
    function sendExact(address to,uint256 amount) private {
        uint256 old=TOKEN.balanceOf(address(this));
        uint256 beforeRecipient=TOKEN.balanceOf(to);
        TOKEN.safeTransfer(to,amount);
        require(TOKEN.balanceOf(address(this))+amount==old && TOKEN.balanceOf(to)==beforeRecipient+amount,"inexact payout");
    }
    function advance(address box,bytes32 burnId,address recipient,uint128 units,uint64 deadline,
                     bytes calldata first,bytes calldata second) external nonReentrant {
        Route storage r=routes[box];
        require(r.enrolled && block.timestamp<=deadline && burnId!=0 && !spent[burnId],"expired or used");
        require(recipient!=address(0)&&recipient!=address(this)&&recipient!=box&&units>0,"recipient");
        uint256 amount=uint256(units)*1e9;
        require(amount<=available && r.used+amount<=r.limit,"limit");
        require(!Gh0stPooledLockbox(box).consumed(burnId) && Gh0stPooledLockbox(box).reserve()>=r.used+amount,"backing");
        bytes32 hash=_hashTypedDataV4(keccak256(abi.encode(TYPEHASH,box,burnId,recipient,units,deadline,r.epoch)));
        address a=ECDSA.recover(hash,first);
        address b=ECDSA.recover(hash,second);
        require(a!=b && operator[a] && operator[b],"need two operators");
        spent[burnId]=true;
        payments[burnId]=Payment(box,recipient,units);
        r.used+=amount;
        outstanding+=amount;
        available-=amount;
        sendExact(recipient,amount);
        emit Advanced(box,burnId,recipient,units);
    }
    // A mismatched advance is a treasury loss. It must never block the proven recipient.
    function resolve(bytes32 burnId,address recipient,uint256 amount) external nonReentrant returns(bool){
        Payment memory paid=payments[burnId];
        if(paid.box!=msg.sender)return false;
        Route storage r=routes[msg.sender];
        require(r.enrolled && Gh0stPooledLockbox(msg.sender).consumed(burnId),"unverified");
        uint256 prior=uint256(paid.units)*1e9;
        delete payments[burnId];
        outstanding-=prior;
        r.used-=prior;
        bool matched=prior==amount&&paid.recipient==recipient;
        if(matched){collect(msg.sender,amount);available+=amount;}
        emit Resolved(msg.sender,burnId,matched);
        return matched;
    }
}

contract Gh0stPooledLockbox is Gh0stLockbox {
    using SafeERC20 for IERC20;
    Gh0stSharedReserve public immutable pool;
    constructor(IArqBurnVerifier verifier_,Gh0stSharedReserve pool_) Gh0stLockbox(verifier_) {
        require(address(pool_).code.length>0 && address(pool_.TOKEN())==address(TOKEN),"pool");
        pool=pool_;
    }
    function deliver(bytes32 id,address recipient,uint256 amount) internal override {
        (address box,,)=pool.payments(id);
        if(box==address(this)){
            TOKEN.forceApprove(address(pool),amount);
            bool matched=pool.resolve(id,recipient,amount);
            TOKEN.forceApprove(address(pool),0);
            if(matched)return;
        }
        transferExact(recipient,amount);
    }
}
