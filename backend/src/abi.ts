import { parseAbi } from "viem";

/** OneSeatGiveaway - enums (Rule/EntryMode/State) are uint8 on the wire. */
export const giveawayAbi = parseAbi([
  "function createGiveaway(address token, uint256 prize, uint32 winnerCount, uint8 rule, uint8 entryMode, uint64 drawBlock) returns (uint256)",
  "function enter(uint256 id)",
  "function commitEntrants(uint256 id, address[] entrants)",
  "function resolve(uint256 id)",
  "function cancel(uint256 id)",
  "function usedNullifier(uint256 id, uint256 nullifier) view returns (bool)",
  "function nextId() view returns (uint256)",
  "function getGiveaway(uint256 id) view returns (address host, address token, uint256 prize, uint32 winnerCount, uint8 rule, uint8 entryMode, uint64 drawBlock, uint8 state, uint256 entrantCount)",
  "function getEntrants(uint256 id) view returns (address[])",
  "event GiveawayCreated(uint256 indexed id, address indexed host, address token, uint256 prize, uint32 winnerCount, uint8 rule, uint8 entryMode, uint64 drawBlock)",
  "event Entered(uint256 indexed id, address indexed account, uint256 indexed nullifier)",
  "event Resolved(uint256 indexed id, bytes32 seed, address[] winners, uint256 perWinner, uint256 leftoverToHost)",
  "event Cancelled(uint256 indexed id)",
]);

/** OneSeatPoll. */
export const pollAbi = parseAbi([
  "function createPoll(uint8 numOptions, uint64 closeBlock, uint8 mode) returns (uint256)",
  "function vote(uint256 id, uint8 option)",
  "function commitVotes(uint256 id, address[] voters, uint8[] options)",
  "function usedNullifier(uint256 id, uint256 nullifier) view returns (bool)",
  "function nextId() view returns (uint256)",
  "function totalVotes(uint256 id) view returns (uint256)",
  "function getPoll(uint256 id) view returns (address host, uint8 numOptions, uint64 closeBlock, uint8 mode, uint256 votes, bool closed)",
  "function getTally(uint256 id) view returns (uint256[])",
  "event PollCreated(uint256 indexed id, address indexed host, uint8 numOptions, uint64 closeBlock, uint8 mode)",
  "event Voted(uint256 indexed id, uint256 indexed nullifier, uint8 option)",
]);

/** Minimal read interface to the Self Agent ID registry. */
export const selfRegistryAbi = parseAbi([
  "function isVerifiedAgent(bytes32 agentKey) view returns (bool)",
  "function getAgentId(bytes32 agentKey) view returns (uint256)",
  "function isProofFresh(uint256 agentId) view returns (bool)",
  "function getHumanNullifier(uint256 agentId) view returns (uint256)",
]);

/** ERC-20 subset the backend uses. */
export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

/** Enum mirrors (keep in sync with the Solidity). */
export const Rule = { FirstN: 0, Random: 1, SplitEqually: 2 } as const;
export const EntryMode = { OffChainTap: 0, OnChainEnter: 1 } as const;
export const GiveawayState = { Open: 0, Resolved: 1, Cancelled: 2 } as const;
export const PollMode = { OnChainVote: 0, OffChainTap: 1 } as const;
