// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.30;
import {Gh0stLockbox} from "./Gh0stLockbox.sol";
import {Gh0stInstantLockbox, Gh0stAttestations} from "./Gh0stInstantLockbox.sol";

/// Total deposits and payouts use separate clocks. Cumulative checkpoints allow
/// exact expiry without iterating over all transfers in the previous day.
library Gh0stWindow {
    struct Point { uint64 at; uint192 total; }
    struct History { Point[] points; }

    function used(History storage h) internal view returns (uint256) {
        uint256 end = h.points.length;
        if (end == 0) return 0;
        uint256 total = h.points[end - 1].total;
        uint256 lo;
        while (lo < end) {
            uint256 mid = lo + (end - lo) / 2;
            if (uint256(h.points[mid].at) + 1 days <= block.timestamp) lo = mid + 1;
            else end = mid;
        }
        return lo == 0 ? total : total - h.points[lo - 1].total;
    }

    function record(History storage h, uint256 amount) internal {
        uint256 n = h.points.length;
        uint256 total = amount + (n == 0 ? 0 : h.points[n - 1].total);
        require(total <= type(uint192).max, "volume overflow");
        if (n != 0 && h.points[n - 1].at == block.timestamp) {
            h.points[n - 1].total = uint192(total);
        } else {
            h.points.push(Point(uint64(block.timestamp), uint192(total)));
        }
    }
}

/// Deposit-backed ARQ EVM route. There is no treasury, advance, or liquidity
/// withdrawal function. The guardian can pause but cannot debit the escrow.
contract Gh0stRollingLockbox is Gh0stLockbox {
    using Gh0stWindow for Gh0stWindow.History;
    uint256 public constant capacity = 8_000_000 ether;
    uint256 public constant singleLimit = 10_000 ether;
    uint256 public constant dayLimit = 100_000 ether;
    uint256 public constant walletDayLimit = 100_000 ether;
    address public immutable guardian;
    Gh0stInstantLockbox public immutable previous;
    bool public paused = true;
    uint64 public generation = 1;
    mapping(address => Gh0stWindow.History) private inbound;
    Gh0stWindow.History private outbound;
    event Status(bool paused, uint64 generation);

    constructor(Gh0stInstantLockbox predecessor, address[12] memory seats, bytes32 roster)
        Gh0stLockbox(new Gh0stAttestations(seats, roster, 0))
    {
        previous = predecessor;
        guardian = predecessor.guardian();
        require(guardian == msg.sender && predecessor.TOKEN() == TOKEN &&
            predecessor.ARQ() == ARQ, "previous route");
        Gh0stAttestations prior = Gh0stAttestations(address(predecessor.verifier()));
        require(prior.escrow() == address(predecessor) && prior.first() == 79125 &&
            prior.rosterCommitment() == roster, "previous committee");
        for (uint256 i; i < 12; ++i) require(prior.member(seats[i]), "unknown seat");
    }

    function setPaused(bool value) external nonReentrant {
        require(msg.sender == guardian && value != paused, "status");
        if (!value) {
            Gh0stAttestations next = Gh0stAttestations(address(verifier));
            require(previous.paused() && next.first() == 79125 &&
                next.epoch() == Gh0stAttestations(address(previous.verifier())).epoch(), "handover");
        }
        paused = value;
        emit Status(value, ++generation);
    }

    function depositedToday(address wallet) public view returns (uint256) {
        return inbound[wallet].used();
    }

    function usedToday() public view returns (uint256) {
        // Carry forward outstanding daily usage on the preceding route.
        return outbound.used() + previous.usedToday();
    }

    function checkDepositRoute(address payer, bytes32 recipient, uint256 amount) internal override {
        require(!paused && previous.paused() && amount <= capacity - reserve, "deposit unavailable");
        require(payer.code.length == 0 && payer != address(this) &&
            recipient == bytes32(abi.encodePacked(bytes12("ARQ-EVM-0001"), payer)), "wallet mismatch");
        require(uint160(payer) < uint160(bytes20(hex"41525101000000000000000000000000000000fc")) ||
            uint160(payer) > uint160(bytes20(hex"41525101000000000000000000000000000000ff")), "reserved alias");
        require(depositedToday(payer) + amount <= walletDayLimit, "wallet deposit limit");
        // Any token or precision failure reverts this update with the deposit.
        inbound[payer].record(amount);
    }

    function deliver(bytes32, address recipient, uint256 amount) internal override {
        require(!paused && previous.paused() && amount <= singleLimit &&
            usedToday() + amount <= dayLimit, "payout unavailable");
        outbound.record(amount);
        transferExact(recipient, amount);
    }
}
