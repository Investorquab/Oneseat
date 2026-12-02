import { createPublicClient, createWalletClient, http, pad, getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { withAttribution } from "@celo/attribution-tags";
import { config } from "./config.js";
import { resolveAttributionCode, warnUntagged } from "./attribution.js";
import { giveawayAbi, pollAbi, selfRegistryAbi, erc20Abi } from "./abi.js";

/** Public client for reads. */
export const publicClient = createPublicClient({
  chain: config.chain,
  transport: http(config.rpcUrl),
});

/** The agent key the Self registry uses: the address left-padded to bytes32. */
export function agentKey(address: string): `0x${string}` {
  return pad(getAddress(address), { size: 32 });
}

export interface HumanResult {
  nullifier: bigint;
  ok: boolean;
}

/** Resolve an address to the unique human behind it (verified agent + fresh proof). */
export async function humanOf(address: string): Promise<HumanResult> {
  const key = agentKey(address);
  const verified = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "isVerifiedAgent",
    args: [key],
  });
  if (!verified) return { nullifier: 0n, ok: false };
  const agentId = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getAgentId",
    args: [key],
  });
  if (agentId === 0n) return { nullifier: 0n, ok: false };
  const fresh = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "isProofFresh",
    args: [agentId],
  });
  if (!fresh) return { nullifier: 0n, ok: false };
  const nullifier = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getHumanNullifier",
    args: [agentId],
  });
  return { nullifier, ok: true };
}

// ---- Operator wallet (optional; required only for writes) --------------------------------------

let _operator: ReturnType<typeof buildOperator> | undefined;

function buildOperator() {
  if (!config.operatorPrivateKey) {
    throw new Error("OPERATOR_PRIVATE_KEY is not set; this action needs the backend operator wallet");
  }
  const account = privateKeyToAccount(config.operatorPrivateKey);
  const base = createWalletClient({ account, chain: config.chain, transport: http(config.rpcUrl) });
  const code = resolveAttributionCode();
  if (!code) {
    warnUntagged();
    return base;
  }
  // Tag every transaction this client sends with the ERC-8021 attribution suffix.
  return base.extend(withAttribution(code));
}

/** The operator wallet client, tagged with the ERC-8021 attribution suffix on every tx. */
export function operator() {
  if (!_operator) _operator = buildOperator();
  return _operator;
}

export function operatorAddress(): `0x${string}` {
  return operator().account.address;
}

/** Common write options (fee abstraction when configured). Typed loosely to bridge viem/Celo fields. */
function writeOpts(params: Record<string, unknown>) {
  const extra = config.feeCurrency ? { feeCurrency: config.feeCurrency } : {};
  return { ...params, chain: config.chain, account: operator().account, ...extra } as never;
}

export async function currentBlock(): Promise<bigint> {
  return publicClient.getBlockNumber();
}

// ---- Giveaway reads ----------------------------------------------------------------------------

export async function getGiveaway(id: bigint) {
  const [host, token, prize, winnerCount, rule, entryMode, drawBlock, state, entrantCount] =
    await publicClient.readContract({
      address: config.giveawayAddress!,
      abi: giveawayAbi,
      functionName: "getGiveaway",
      args: [id],
    });
  return { id, host, token, prize, winnerCount, rule, entryMode, drawBlock, state, entrantCount };
}

export async function getEntrants(id: bigint): Promise<readonly `0x${string}`[]> {
  return publicClient.readContract({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "getEntrants",
    args: [id],
  });
}

export async function giveawayNextId(): Promise<bigint> {
  return publicClient.readContract({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "nextId",
  });
}

// ---- Giveaway writes (operator) ----------------------------------------------------------------

export async function commitEntrants(id: bigint, entrants: `0x${string}`[]): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "commitEntrants",
    args: [id, entrants],
  }));
}

export async function resolveGiveaway(id: bigint): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "resolve",
    args: [id],
  }));
}

// ---- Poll reads/writes -------------------------------------------------------------------------

export async function getPoll(id: bigint) {
  const [host, numOptions, closeBlock, mode, votes, closed] = await publicClient.readContract({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "getPoll",
    args: [id],
  });
  return { id, host, numOptions, closeBlock, mode, votes, closed };
}

export async function pollNextId(): Promise<bigint> {
  return publicClient.readContract({ address: config.pollAddress!, abi: pollAbi, functionName: "nextId" });
}

export async function getTally(id: bigint): Promise<readonly bigint[]> {
  return publicClient.readContract({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "getTally",
    args: [id],
  });
}

export async function commitVotes(id: bigint, voters: `0x${string}`[], options: number[]): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "commitVotes",
    args: [id, voters, options],
  }));
}

// ---- Operator-funded creation (used by the Telegram/host flows) --------------------------------

/** Approve the giveaway contract to pull `amount` of `token` from the operator, if needed. */
export async function approveGiveawaySpend(token: `0x${string}`, amount: bigint): Promise<void> {
  const owner = operatorAddress();
  const allowance = await publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, config.giveawayAddress!],
  });
  if (allowance >= amount) return;
  const hash = await operator().writeContract(writeOpts({
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [config.giveawayAddress!, amount],
  }));
  await waitForTx(hash);
}

export async function createGiveawayAsOperator(args: {
  token: `0x${string}`;
  prize: bigint;
  winnerCount: number;
  rule: number;
  entryMode: number;
  drawBlock: bigint;
}): Promise<`0x${string}`> {
  await approveGiveawaySpend(args.token, args.prize);
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "createGiveaway",
    args: [args.token, args.prize, args.winnerCount, args.rule, args.entryMode, args.drawBlock],
  }));
}

export async function createPollAsOperator(numOptions: number, closeBlock: bigint, mode: number): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "createPoll",
    args: [numOptions, closeBlock, mode],
  }));
}

export async function waitForTx(hash: `0x${string}`) {
  return publicClient.waitForTransactionReceipt({ hash });
}
