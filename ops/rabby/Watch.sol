// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Runtime only, executed locally against an authenticated ARQ state snapshot.
contract Watch {
    mapping(address => uint256) public balanceOf;
    mapping(address => bytes32) public nativeAddress;
    bytes32 public stateRoot;
    uint256 public height;
    string public constant name = "Wrapped GH0ST (ARQ view only)";
    string public constant symbol = "wGH0ST";
    uint8 public constant decimals = 9;
}
