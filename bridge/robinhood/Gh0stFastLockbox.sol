// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;

import {Gh0stLockbox, IArqBurnVerifier} from "./Gh0stLockbox.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

contract Gh0stFastLockbox is Gh0stLockbox {
    using SafeERC20 for IERC20;
    uint256 public constant FAST_CAP = 8_000_000 ether;
    address public immutable treasury;
    address public immutable operator;
    uint256 public available;
    uint256 public outstanding;

    struct Advance { address recipient; uint128 units; }
    mapping(bytes32 => Advance) public advances;
    event Advanced(bytes32 indexed burnId, address indexed recipient, uint128 units);
    event AdvanceResolved(bytes32 indexed burnId, uint256 amount, bool reimbursed);

    constructor(IArqBurnVerifier verifier_, address treasury_, address operator_) Gh0stLockbox(verifier_) {
        require(treasury_ != address(0) && operator_ != address(0), "missing reserve role");
        treasury = treasury_;
        operator = operator_;
    }

    function fund(uint256 amount) external nonReentrant {
        require(msg.sender == treasury && amount > 0, "invalid funding");
        require(amount <= FAST_CAP - available - outstanding, "reserve cap");
        uint256 beforeBalance = TOKEN.balanceOf(address(this));
        TOKEN.safeTransferFrom(treasury, address(this), amount);
        require(TOKEN.balanceOf(address(this)) == beforeBalance + amount, "inexact funding");
        available += amount;
    }

    function withdrawLiquidity(uint256 amount) external nonReentrant {
        require(msg.sender == treasury && amount > 0 && amount <= available, "invalid withdrawal");
        available -= amount;
        transferExact(treasury, amount);
    }

    // The operator authenticates the Category 5 certificate before advancing treasury capital.
    function advance(bytes32 burnId, address recipient, uint128 units) external nonReentrant {
        require(msg.sender == operator, "operator required");
        require(burnId != bytes32(0) && !consumed[burnId] && advances[burnId].units == 0, "unavailable burn");
        require(recipient != address(0) && recipient != address(this) && units > 0, "invalid advance");
        uint256 amount = uint256(units) * SCALE;
        require(amount <= available, "insufficient fast liquidity");
        available -= amount;
        outstanding += amount;
        advances[burnId] = Advance(recipient, units);
        transferExact(recipient, amount);
        emit Advanced(burnId, recipient, units);
    }

    function deliver(bytes32 burnId, address recipient, uint256 amount) internal override {
        Advance memory prior = advances[burnId];
        if (prior.units != 0) {
            delete advances[burnId];
            uint256 advanced = uint256(prior.units) * SCALE;
            outstanding -= advanced;
            bool matches = prior.recipient == recipient && advanced == amount;
            emit AdvanceResolved(burnId, advanced, matches);
            if (matches) {
                available += amount;
                return;
            }
        }
        transferExact(recipient, amount);
    }
}
