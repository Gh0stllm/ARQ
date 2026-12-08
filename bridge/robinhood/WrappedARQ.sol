// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;

// Trust model: the verifier is the sole trust anchor. A canonical depositId
// (unique per source chain + lockbox + deposit event) prevents double-minting.
// Verifier correctness and liveness are outside this contract's scope.

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IDepositVerifier {
    /// Returns (depositId, evmRecipient, amount). Reverts on invalid proof.
    function verifyDeposit(
        bytes32 sourceChain,
        bytes32 lockbox,
        uint256 destChainId,
        address wrappedToken,
        bytes calldata proof
    ) external view returns (bytes32 depositId, address recipient, uint128 amount);
}

contract WrappedARQ is ERC20 {
    uint8  private constant _DECIMALS   = 9;
    uint256 public constant MAX_SUPPLY  = 100_000_000 * 10**9;

    IDepositVerifier public immutable verifier;
    bytes32          public immutable sourceChain;   // ARQ genesis chain ID
    bytes32          public immutable lockbox;        // native lockbox address (bytes32)

    uint256 private _withdrawalNonce;

    mapping(bytes32 => bool) public consumed;

    event Deposit(bytes32 indexed depositId, address indexed recipient, uint128 amount);
    event Withdrawal(
        uint256 indexed nonce,
        bytes32 indexed sourceChain,
        bytes32 indexed arqRecipient,
        address evmSender,
        uint128 amount
    );

    constructor(
        address _verifier,
        bytes32 _sourceChain,
        bytes32 _lockbox
    ) ERC20("Wrapped ARQ", "wARQ") {
        require(_verifier != address(0) && _verifier.code.length > 0, "bad verifier");
        require(_sourceChain != bytes32(0) && _lockbox != bytes32(0), "zero domain");
        verifier    = IDepositVerifier(_verifier);
        sourceChain = _sourceChain;
        lockbox     = _lockbox;
    }

    function decimals() public pure override returns (uint8) { return _DECIMALS; }

    /// Permissionless: anyone submits a proof of a native ARQ deposit.
    function claim(bytes calldata proof) external {
        (bytes32 depositId, address recipient, uint128 amount) =
            verifier.verifyDeposit(sourceChain, lockbox, block.chainid, address(this), proof);

        require(depositId != bytes32(0), "zero depositId");
        require(recipient != address(0), "zero recipient");
        require(amount    != 0,          "zero amount");
        require(!consumed[depositId],    "already consumed");

        consumed[depositId] = true; // mark before mint (CEI)

        require(totalSupply() + amount <= MAX_SUPPLY, "cap exceeded");
        _mint(recipient, amount);

        emit Deposit(depositId, recipient, amount);
    }

    /// Burns caller's tokens and records a withdrawal intent to native ARQ.
    function burnToARQ(bytes32 arqRecipient, uint128 amount) external {
        require(arqRecipient != bytes32(0), "zero arq recipient");
        require(amount != 0,                "zero amount");

        _burn(msg.sender, amount); // reverts if insufficient balance

        uint256 nonce = ++_withdrawalNonce;
        emit Withdrawal(nonce, sourceChain, arqRecipient, msg.sender, amount);
    }
}