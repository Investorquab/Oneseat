// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISelfAgentRegistry} from "../interfaces/ISelfAgentRegistry.sol";

/// @title MockSelfAgentRegistry
/// @notice Test double for the Self Agent ID registry. Lets tests register wallets under a chosen
///         human nullifier and freshness, so "two agents, same person" can be exercised locally.
/// @dev NOT for deployment. The deploy script always points at the real registry on Celo.
contract MockSelfAgentRegistry is ISelfAgentRegistry {
    mapping(bytes32 => uint256) public agentIdOf;
    mapping(uint256 => uint256) public nullifierOf;
    mapping(uint256 => bool) public freshOf;
    uint256 public nextId = 1;

    /// @notice Register (or update) `wallet` as an agent of the human identified by `nullifier`.
    /// @param fresh whether the human proof is considered fresh (unexpired).
    function setAgent(address wallet, uint256 nullifier, bool fresh) external returns (uint256 id) {
        bytes32 key = bytes32(uint256(uint160(wallet)));
        id = agentIdOf[key];
        if (id == 0) {
            id = nextId++;
            agentIdOf[key] = id;
        }
        nullifierOf[id] = nullifier;
        freshOf[id] = fresh;
    }

    /// @notice Remove `wallet`'s registration entirely (simulates deregistration).
    function clearAgent(address wallet) external {
        bytes32 key = bytes32(uint256(uint160(wallet)));
        uint256 id = agentIdOf[key];
        if (id != 0) {
            delete nullifierOf[id];
            delete freshOf[id];
            delete agentIdOf[key];
        }
    }

    function isVerifiedAgent(bytes32 agentKey) external view returns (bool) {
        return agentIdOf[agentKey] != 0;
    }

    function getAgentId(bytes32 agentKey) external view returns (uint256) {
        return agentIdOf[agentKey];
    }

    function isProofFresh(uint256 agentId) external view returns (bool) {
        return freshOf[agentId];
    }

    function getHumanNullifier(uint256 agentId) external view returns (uint256) {
        return nullifierOf[agentId];
    }
}
