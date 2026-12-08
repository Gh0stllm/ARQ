// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// Must authenticate the successful native burn, its unique ID, and every route field
/// against the enrolled ARQ Category 5 quorum. This interface does not implement finality.
interface IArqBurnVerifier {
    function verify(bytes calldata proof, bytes32 arqChain, uint256 returnChain,
        address lockbox, address token) external view returns (bytes32 burnId, address recipient, uint128 units);
}

/// Escrow component only. An authenticated deposit importer and production burn verifier
/// are required before it can be used for a real round trip.
contract Gh0stLockbox is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public constant TOKEN = IERC20(address(bytes20(hex"2eb2849cde7957b86d0dfd4b59e450a9f9d15559")));
    uint256 public constant ROBINHOOD = 4663;
    bytes32 public constant ARQ = 0x72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f;
    uint256 public constant SCALE = 1e9; // Robinhood 18 decimals, native pilot 9 decimals.
    IArqBurnVerifier public immutable verifier;
    uint256 public depositNonce;
    uint256 public reserve;
    mapping(bytes32 => bool) public consumed;

    event Deposited(uint256 indexed nonce, address indexed payer, bytes32 indexed arqRecipient,
                    uint256 tokenAmount, uint128 units);
    event Released(bytes32 indexed burnId, address indexed recipient, uint256 tokenAmount, uint128 units);

    constructor(IArqBurnVerifier verifier_) {
        require(block.chainid == ROBINHOOD && address(TOKEN).code.length > 0, "wrong token or chain");
        require(address(verifier_).code.length > 0, "missing verifier");
        verifier = verifier_;
    }

    function checkDepositRoute(address, bytes32, uint256) internal view virtual {}
    function checkReturnRoute(address) internal view virtual {}

    function deposit(uint256 tokenAmount, bytes32 arqRecipient) external nonReentrant {
        require(block.chainid == ROBINHOOD && arqRecipient != bytes32(0), "invalid route");
        checkDepositRoute(msg.sender, arqRecipient, tokenAmount);
        uint256 units = tokenAmount / SCALE;
        require(units != 0 && units <= type(uint128).max && tokenAmount % SCALE == 0, "invalid precision");
        uint256 beforeBalance = TOKEN.balanceOf(address(this));
        TOKEN.safeTransferFrom(msg.sender, address(this), tokenAmount);
        require(TOKEN.balanceOf(address(this)) == beforeBalance + tokenAmount, "inexact deposit");
        reserve += tokenAmount;
        emit Deposited(++depositNonce, msg.sender, arqRecipient, tokenAmount, uint128(units));
    }

    function release(bytes calldata proof) external nonReentrant {
        require(block.chainid == ROBINHOOD, "wrong chain");
        (bytes32 burnId, address recipient, uint128 units) =
            verifier.verify(proof, ARQ, ROBINHOOD, address(this), address(TOKEN));
        require(burnId != bytes32(0) && !consumed[burnId], "invalid burn");
        require(recipient != address(0) && recipient != address(this) && units != 0, "invalid release");
        checkReturnRoute(recipient);
        uint256 tokenAmount = uint256(units) * SCALE;
        require(reserve >= tokenAmount, "reserve exceeded");
        consumed[burnId] = true;
        reserve -= tokenAmount;
        deliver(burnId, recipient, tokenAmount);
        emit Released(burnId, recipient, tokenAmount, units);
    }

    function deliver(bytes32, address recipient, uint256 tokenAmount) internal virtual {
        transferExact(recipient, tokenAmount);
    }

    function transferExact(address recipient, uint256 tokenAmount) internal {
        uint256 beforeEscrow = TOKEN.balanceOf(address(this));
        uint256 beforeRecipient = TOKEN.balanceOf(recipient);
        TOKEN.safeTransfer(recipient, tokenAmount);
        require(TOKEN.balanceOf(recipient) == beforeRecipient + tokenAmount &&
                TOKEN.balanceOf(address(this)) == beforeEscrow - tokenAmount, "inexact release");
    }
}

// Single-deposit pilot. A relayer can deliver proofs but cannot substitute a
// beneficiary, change the receiving ARQ account, or spend from the payer.
contract Gh0stRoundTripLockbox is Gh0stLockbox {
    address public immutable payingWallet;
    bytes32 public immutable arqReceiver;
    address public immutable robinhoodReceiver;
    uint256 public constant PRINCIPAL = 1_000_000 * 10**18;

    constructor(IArqBurnVerifier verifier_, address payer, bytes32 entry, address destination)
        Gh0stLockbox(verifier_) {
        require(payer != address(0) && entry != 0 && destination != address(0) &&
                destination != address(this), "missing pilot route");
        payingWallet = payer;
        arqReceiver = entry;
        robinhoodReceiver = destination;
    }

    function checkDepositRoute(address payer, bytes32 entry, uint256 amount) internal view override {
        require(depositNonce == 0 && payer == payingWallet && entry == arqReceiver &&
                amount == PRINCIPAL, "pilot deposit mismatch");
    }

    function checkReturnRoute(address destination) internal view override {
        require(destination == robinhoodReceiver, "pilot return wallet mismatch");
    }
}
