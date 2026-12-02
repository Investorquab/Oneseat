// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISelfAgentRegistry} from "./interfaces/ISelfAgentRegistry.sol";

/// @title SelfGated
/// @notice Shared base that resolves an address to the unique human behind it, using the Self
///         Agent ID registry. OneSeat's giveaway and poll both inherit this so "one real person"
///         is enforced the same way everywhere.
/// @dev The gate is: the address is a verified agent AND its human proof is fresh. The identity
///      that counts is the HUMAN NULLIFIER, not the wallet — so two agents/wallets owned by the
///      same person collapse to one seat. This is the core difference from a per-wallet check.
abstract contract SelfGated {
    /// @notice The Self Agent ID registry this deployment checks against. Immutable.
    ISelfAgentRegistry public immutable registry;

    error ZeroRegistry();

    constructor(address registry_) {
        if (registry_ == address(0)) revert ZeroRegistry();
        registry = ISelfAgentRegistry(registry_);
    }

    /// @dev The Self registry keys agents by their wallet address cast to bytes32.
    function _agentKey(address a) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(a)));
    }

    /// @notice Resolve `a` to the human nullifier behind it.
    /// @return nullifier the unique-per-person id (meaningful only when `ok` is true)
    /// @return ok true if `a` is a verified agent with a fresh human proof
    function humanOf(address a) public view returns (uint256 nullifier, bool ok) {
        bytes32 key = _agentKey(a);
        if (!registry.isVerifiedAgent(key)) return (0, false);
        uint256 agentId = registry.getAgentId(key);
        if (agentId == 0 || !registry.isProofFresh(agentId)) return (0, false);
        return (registry.getHumanNullifier(agentId), true);
    }

    /// @notice True if `a` is a verified, human-backed agent right now.
    function isHuman(address a) public view returns (bool) {
        (, bool ok) = humanOf(a);
        return ok;
    }
}
