// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;
import {Gh0stLockbox, IArqBurnVerifier} from "./Gh0stLockbox.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// Staging only. The EVM trusts eight bridge signers. No Category 5 proof
/// is checked on Robinhood. This verifier is bound to its creating escrow.
contract Gh0stAttestations is IArqBurnVerifier, EIP712 {
    bytes32 private constant TYPEHASH = keccak256(
        "Withdrawal(bytes32 arq,address box,address token,bytes32 epoch,uint64 generation,uint64 height,bytes32 root,bytes32 burnId,address recipient,uint128 units,uint64 expiry)"
    );
    address public immutable escrow;
    bytes32 private constant BIND = keccak256(
        "Handover(address box,bytes32 roster,uint64 first,bytes32 parent,bytes32 epoch)"
    );
    bytes32 public immutable rosterCommitment;
    bytes32 public epoch;
    uint64 public first;
    mapping(address => bool) public member;

    struct Claim {
        uint64 height;
        bytes32 root;
        bytes32 burnId;
        address recipient;
        uint128 units;
        uint64 expiry;
    }

    constructor(address[12] memory seats, bytes32 pin, uint64 start) EIP712("GH0ST instant", "1") {
        require(pin != 0 && (start == 0 || start > 4), "epoch");
        escrow = msg.sender;
        rosterCommitment = start == 0 ? pin : bytes32(0);
        if (start != 0) epoch = pin;
        first = start;
        for (uint256 i; i < seats.length; ++i) {
            address key = seats[i];
            require(key != address(0) && !member[key], "invalid seat");
            member[key] = true;
        }
    }

    // A zero starting height keeps the verifier disabled. The guardian and
    // eight bridge seats must bind the precommitted roster once, while paused.
    function bind(bytes32 committee, bytes32 roster, uint64 start, bytes32 parent,
                  bytes calldata signatures) external {
        Gh0stInstantLockbox box = Gh0stInstantLockbox(escrow);
        require(first == 0 && start > 4 && parent != 0 && box.paused(), "epoch");
        require(msg.sender == box.guardian(), "guardian");
        bytes32 arq = box.ARQ();
        require(keccak256(abi.encode(arq, committee, roster)) == rosterCommitment, "roster");
        bytes32 pin = keccak256(abi.encode(arq, committee, roster, start, parent));
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(
            BIND, escrow, rosterCommitment, start, parent, pin
        )));
        checkEight(signatures, digest);
        first = start;
        epoch = pin;
        emit Bound(start, parent, pin);
    }

    event Bound(uint64 first, bytes32 parent, bytes32 epoch);

    function verify(bytes calldata proof, bytes32 arq, uint256 chain, address box, address token)
        external view returns (bytes32, address, uint128)
    {
        require(msg.sender == escrow && box == escrow && chain == block.chainid && chain == 4663, "route");
        // Six ABI words followed by eight fixed-width, address-sorted signatures.
        require(proof.length == 192 + 8 * 65, "quorum length");
        Claim memory q = abi.decode(proof[:192], (Claim));
        require(first != 0 && q.height >= first && q.root != 0, "height or root");
        require(block.timestamp <= q.expiry && q.expiry <= block.timestamp + 5 minutes, "expiry");
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(
            TYPEHASH, arq, box, token, epoch, Gh0stInstantLockbox(escrow).generation(),
            q.height, q.root, q.burnId, q.recipient, q.units, q.expiry
        )));
        checkEight(proof[192:], digest);
        return (q.burnId, q.recipient, q.units);
    }

    function checkEight(bytes calldata proof, bytes32 digest) private view {
        require(proof.length == 8 * 65, "quorum");
        address previous;
        for (uint256 p = 0; p < proof.length; p += 65) {
            address key = ECDSA.recover(digest, proof[p:p + 65]);
            require(key > previous && member[key], "signatures");
            previous = key;
        }
    }
}

/// Standalone route. Neither legacy user deposits nor advance liquidity are accessible.
/// Amount limits use the token's 18-decimal units. The guardian cannot withdraw funds.
contract Gh0stInstantLockbox is Gh0stLockbox {
    address public immutable guardian;
    uint256 public immutable capacity;
    uint256 public immutable singleLimit;
    uint256 public immutable dayLimit;
    uint64 public generation = 1;
    bool public paused = true;
    struct Bucket { uint64 hour; uint192 paid; }
    Bucket[25] private history;
    event Status(bool paused, uint64 generation);

    constructor(address[12] memory seats, bytes32 pin, uint64 start, address guard,
                uint192 cap, uint192 perWithdrawal, uint192 perDay)
        Gh0stLockbox(new Gh0stAttestations(seats, pin, start))
    {
        require(guard != address(0) && perWithdrawal >= SCALE && perWithdrawal <= perDay && perDay <= cap, "limits");
        guardian = guard;
        capacity = cap;
        singleLimit = perWithdrawal;
        dayLimit = perDay;
    }

    function setPaused(bool value) external nonReentrant {
        require(msg.sender == guardian && value != paused, "status");
        require(value || Gh0stAttestations(address(verifier)).first() > 4, "pending handover");
        paused = value;
        emit Status(value, ++generation);
    }

    function checkDepositRoute(address, bytes32, uint256 amount) internal view override {
        require(!paused && amount <= capacity - reserve, "deposit unavailable");
    }

    // Conservatively includes the partial oldest hour in the rolling 24h limit.
    function usedToday() public view returns (uint256 total) {
        uint256 hour = block.timestamp / 1 hours;
        for (uint256 i; i < history.length; ++i) {
            Bucket memory b = history[i];
            if (uint256(b.hour) + 24 >= hour) total += b.paid;
        }
    }

    function deliver(bytes32, address recipient, uint256 amount) internal override {
        require(!paused && amount <= singleLimit && usedToday() + amount <= dayLimit, "payout unavailable");
        uint64 hour = uint64(block.timestamp / 1 hours);
        Bucket storage b = history[hour % history.length];
        if (b.hour != hour) {
            b.hour = hour;
            b.paid = 0;
        }
        b.paid += uint192(amount);
        transferExact(recipient, amount);
    }
}
