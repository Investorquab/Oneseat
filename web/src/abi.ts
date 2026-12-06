import { parseAbi } from "viem";

/** Giveaway read + host-create + the Resolved event used by "check a draw". */
export const giveawayAbi = parseAbi([
  "function createGiveaway(address token, uint256 prize, uint32 winnerCount, uint8 rule, uint8 entryMode, uint64 drawBlock) returns (uint256)",
  "function nextId() view returns (uint256)",
  "function getGiveaway(uint256 id) view returns (address host, address token, uint256 prize, uint32 winnerCount, uint8 rule, uint8 entryMode, uint64 drawBlock, uint8 state, uint256 entrantCount)",
  "function getEntrants(uint256 id) view returns (address[])",
  "event Resolved(uint256 indexed id, bytes32 seed, address[] winners, uint256 perWinner, uint256 leftoverToHost)",
]);

export const pollAbi = parseAbi([
  "function createPoll(uint8 numOptions, uint64 closeBlock, uint8 mode) returns (uint256)",
  "function nextId() view returns (uint256)",
  "function getPoll(uint256 id) view returns (address host, uint8 numOptions, uint64 closeBlock, uint8 mode, uint256 votes, bool closed)",
  "function getTally(uint256 id) view returns (uint256[])",
]);

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

/** ERC-8004 identity registry reads (ERC-721-shaped) used by the open demo to verify agentId on-chain. */
export const identityAbi = parseAbi([
  "function ownerOf(uint256 id) view returns (address)",
  "function tokenURI(uint256 id) view returns (string)",
]);

export const Rule = { FirstN: 0, Random: 1, SplitEqually: 2 } as const;
export const EntryMode = { OffChainTap: 0, OnChainEnter: 1 } as const;
export const PollMode = { OnChainVote: 0, OffChainTap: 1 } as const;
export const ruleName = ["First N", "Random", "Split equally"];
export const stateName = ["Open", "Resolved", "Cancelled"];
