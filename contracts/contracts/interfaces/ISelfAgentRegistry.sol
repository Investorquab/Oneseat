// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISelfAgentRegistry
/// @notice Minimal view interface to the Self Agent ID registry on Celo.
/// @dev Self Agent ID binds an agent's signing key to a zero-knowledge passport proof of one
///      real, unique human. The registry is a soulbound ERC-721 ("Self Agent ID" / "SAID").
///      Deployed addresses:
///        - Celo Mainnet (42220):  0xaC3DF9ABf80d0F5c020C06B04Cced27763355944
///        - Celo Sepolia (11142220): 0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379
///
///      The `agentKey` for an EOA/agent wallet is its address cast to bytes32:
///        bytes32(uint256(uint160(addr)))
///
///      The HUMAN NULLIFIER is the unique-per-person value: one real human can back up to
///      `maxAgentsPerHuman()` agents (10 on mainnet), but every one of those agents resolves to
///      the SAME nullifier. OneSeat dedupes by nullifier, so "fifty wallets, one person" counts
///      as a single seat. Verified first-hand on Celo mainnet (2026-12-02): name() = "Self Agent
///      ID", symbol() = "SAID", maxAgentsPerHuman() = 10.
interface ISelfAgentRegistry {
    /// @notice True if `agentKey` is a registered, verified agent.
    function isVerifiedAgent(bytes32 agentKey) external view returns (bool);

    /// @notice The agent id (ERC-721 token id) bound to `agentKey`; 0 if none.
    function getAgentId(bytes32 agentKey) external view returns (uint256);

    /// @notice True if the human proof behind `agentId` has not expired.
    function isProofFresh(uint256 agentId) external view returns (bool);

    /// @notice The unique human nullifier behind `agentId` (same for every agent of one person).
    function getHumanNullifier(uint256 agentId) external view returns (uint256);
}
