import { parseUnits } from "viem";
import * as db from "./db.js";
import * as chain from "./chain.js";
import { config } from "./config.js";
import { EntryMode, GiveawayState, PollMode, Rule } from "./abi.js";

/**
 * Framework-independent engine shared by the HTTP API and the Telegram bot.
 *
 * The caller (API/bot) runs the Self gate first, so every participant action arrives with a verified
 * `nullifier` (the unique human) and `address` (the agent wallet). OneSeat's "one per person" rule is
 * keyed on the nullifier here and, independently, on-chain by the contracts - defence in depth.
 */

export interface ActingAgent {
  nullifier: string;
  address: `0x${string}`;
  agentId: string;
}

export type Result = { ok: true; [k: string]: unknown } | { ok: false; reason: string };

// ---- Seats (the x402 join / activation) --------------------------------------------------------

/** Record a seat after a verified + paid join. Idempotent: a second call for the same person is a no-op. */
export function activateSeat(agent: ActingAgent, joinTx?: string) {
  const existed = db.hasSeat(agent.nullifier);
  const seat = db.recordSeat(agent.nullifier, agent.address, agent.agentId, joinTx);
  return { seat, alreadyHadSeat: existed };
}

export function hasSeat(nullifier: string): boolean {
  return db.hasSeat(nullifier);
}

/** Backfill a seat's x402 join tx once settlement is known (the exact flow settles after the handler). */
export function recordJoinTx(nullifier: string, tx: string): void {
  db.setSeatJoinTx(nullifier, tx);
}

// ---- Enter a giveaway (off-chain tap) ----------------------------------------------------------

/**
 * Participation options. The x402 agent path requires a paid seat; OneSeat Accounts (Self-verified at
 * registration, one per nullifier) take part without one, so they pass `requireSeat: false`.
 */
export interface ParticipateOpts {
  requireSeat?: boolean;
}

/** The acting agent for a OneSeat Account: its nullifier plus the agent wallet the operator commits. */
export function actingFromAccount(a: { nullifier: string; agentAddress: `0x${string}`; agentId: string }): ActingAgent {
  return { nullifier: a.nullifier, address: a.agentAddress, agentId: a.agentId };
}

export async function enterGiveaway(giveawayId: number, agent: ActingAgent, opts: ParticipateOpts = {}): Promise<Result> {
  if ((opts.requireSeat ?? true) && !db.hasSeat(agent.nullifier)) return { ok: false, reason: "no_seat" };
  const g = await chain.getGiveaway(BigInt(giveawayId));
  if (g.state !== GiveawayState.Open) return { ok: false, reason: "not_open" };
  if (g.entryMode !== EntryMode.OffChainTap) return { ok: false, reason: "not_tap_mode" };
  const block = await chain.currentBlock();
  if (block >= g.drawBlock) return { ok: false, reason: "closed_for_entries" };
  const added = db.addTapEntry(giveawayId, agent.nullifier, agent.address);
  if (!added) return { ok: false, reason: "already_entered" };
  return { ok: true, pending: true };
}

/** Operator commits all pending tap entries for a giveaway on-chain (deduped again by the contract). */
export async function flushEntries(giveawayId: number): Promise<Result> {
  const pending = db.pendingEntries(giveawayId);
  if (pending.length === 0) return { ok: true, committed: 0 };
  const addresses = pending.map((p) => p.address as `0x${string}`);
  const tx = await chain.commitEntrants(BigInt(giveawayId), addresses);
  await chain.waitForTx(tx);
  db.markEntriesCommitted(giveawayId, tx);
  return { ok: true, committed: addresses.length, tx };
}

// ---- Vote in a poll (off-chain tap) ------------------------------------------------------------

export async function voteInPoll(
  pollId: number,
  agent: ActingAgent,
  option: number,
  opts: ParticipateOpts = {}
): Promise<Result> {
  if ((opts.requireSeat ?? true) && !db.hasSeat(agent.nullifier)) return { ok: false, reason: "no_seat" };
  const p = await chain.getPoll(BigInt(pollId));
  if (p.closed) return { ok: false, reason: "closed" };
  if (p.mode !== PollMode.OffChainTap) return { ok: false, reason: "not_tap_mode" };
  if (option < 0 || option >= p.numOptions) return { ok: false, reason: "bad_option" };
  const added = db.addTapVote(pollId, agent.nullifier, agent.address, option);
  if (!added) return { ok: false, reason: "already_voted" };
  return { ok: true, pending: true };
}

export async function flushVotes(pollId: number): Promise<Result> {
  const pending = db.pendingVotes(pollId);
  if (pending.length === 0) return { ok: true, committed: 0 };
  const voters = pending.map((p) => p.address as `0x${string}`);
  const options = pending.map((p) => p.option);
  const tx = await chain.commitVotes(BigInt(pollId), voters, options);
  await chain.waitForTx(tx);
  db.markVotesCommitted(pollId, tx);
  return { ok: true, committed: voters.length, tx };
}

// ---- Resolve due giveaways (watcher) -----------------------------------------------------------

/** Resolve every open giveaway whose draw block has passed. Returns the ids resolved. */
export async function resolveDueGiveaways(): Promise<number[]> {
  if (!config.giveawayAddress) return [];
  const next = await chain.giveawayNextId();
  const block = await chain.currentBlock();
  const resolved: number[] = [];
  for (let id = 1n; id < next; id++) {
    const g = await chain.getGiveaway(id);
    if (g.state === GiveawayState.Open && block > g.drawBlock) {
      // Commit any still-pending tap entries first, then resolve.
      await flushEntries(Number(id)).catch(() => undefined);
      const tx = await chain.resolveGiveaway(id);
      await chain.waitForTx(tx);
      resolved.push(Number(id));
    }
  }
  return resolved;
}

// ---- Read models for the API/web ---------------------------------------------------------------

export async function giveawayView(id: number) {
  const g = await chain.getGiveaway(BigInt(id));
  const meta = db.getGiveawayMeta(id);
  return {
    id,
    host: g.host,
    token: g.token,
    prize: g.prize.toString(),
    winnerCount: g.winnerCount,
    rule: g.rule,
    entryMode: g.entryMode,
    drawBlock: g.drawBlock.toString(),
    state: g.state,
    entrantCount: Number(g.entrantCount),
    title: meta?.title,
    description: meta?.description,
  };
}

export async function pollView(id: number) {
  const p = await chain.getPoll(BigInt(id));
  const tally = await chain.getTally(BigInt(id));
  const meta = db.getPollMeta(id);
  return {
    id,
    host: p.host,
    numOptions: p.numOptions,
    closeBlock: p.closeBlock.toString(),
    mode: p.mode,
    closed: p.closed,
    totalVotes: Number(p.votes),
    tally: tally.map((t) => Number(t)),
    question: meta?.question,
    options: meta?.options,
  };
}

// ---- Operator-funded hosting (used by the Telegram admin commands) -----------------------------

const RULE_BY_NAME: Record<string, number> = {
  random: Rule.Random,
  first: Rule.FirstN,
  firstn: Rule.FirstN,
  split: Rule.SplitEqually,
};

/** Create and fund a giveaway from the operator wallet (off-chain-tap mode). */
export async function hostGiveaway(args: {
  prize: string;
  winners: number;
  rule: string;
  drawIn: number;
  title: string;
  /** Prize token (address + decimals). Defaults to the x402 join stablecoin (config.usdc). */
  token?: { address: `0x${string}`; decimals: number };
}): Promise<{ id: number; tx: string }> {
  const rule = RULE_BY_NAME[args.rule.toLowerCase()];
  if (rule === undefined) throw new Error("rule must be random | first | split");
  const prizeToken = args.token ?? config.usdc;
  const id = await chain.giveawayNextId();
  const prizeUnits = parseUnits(args.prize, prizeToken.decimals);
  const drawBlock = (await chain.currentBlock()) + BigInt(args.drawIn);
  const tx = await chain.createGiveawayAsOperator({
    token: prizeToken.address,
    prize: prizeUnits,
    winnerCount: args.winners,
    rule,
    entryMode: EntryMode.OffChainTap,
    drawBlock,
  });
  await chain.waitForTx(tx);
  db.setGiveawayMeta(Number(id), args.title, "");
  return { id: Number(id), tx };
}

/** Create a poll from the operator wallet (off-chain-tap mode). */
export async function hostPoll(args: {
  options: string[];
  closeIn: number;
  question: string;
}): Promise<{ id: number; tx: string }> {
  if (args.options.length < 2 || args.options.length > 32) throw new Error("need 2-32 options");
  const id = await chain.pollNextId();
  const closeBlock = (await chain.currentBlock()) + BigInt(args.closeIn);
  const tx = await chain.createPollAsOperator(args.options.length, closeBlock, PollMode.OffChainTap);
  await chain.waitForTx(tx);
  db.setPollMeta(Number(id), args.question, args.options);
  return { id: Number(id), tx };
}

export function stats() {
  return { seats: db.seatCount(), accounts: db.accountCount(), network: config.network };
}

// ---- Host-funded giveaways from a Telegram group -----------------------------------------------

/**
 * Prepare a giveaway the host funds from their own wallet (no custody: OneSeat never touches the
 * prize). Records a pending request keyed by its exact parameters so the watcher can match the host's
 * GiveawayCreated event and post it in the group. Returns the transactions for the host to send.
 */
export async function prepareHostGiveaway(args: {
  chatId: string;
  hostTg: string;
  nullifier: string;
  amount: string;
  winners: number;
  rule: number;
  durationBlocks: bigint;
  title: string;
}): Promise<
  | { pendingId: number; drawBlock: bigint; prize: bigint; txs: { to: `0x${string}`; value: string; data: `0x${string}` }[] }
  | { error: string }
> {
  if (!config.giveawayAddress) return { error: "No giveaway contract configured." };
  let prize: bigint;
  try {
    prize = parseUnits(args.amount, config.usdc.decimals);
  } catch {
    return { error: "amount must be a number, e.g. amount=0.5" };
  }
  if (prize <= 0n) return { error: "amount must be greater than 0" };
  if (!Number.isInteger(args.winners) || args.winners < 1 || args.winners > 1000) return { error: "winners must be 1-1000" };
  const drawBlock = (await chain.currentBlock()) + args.durationBlocks;
  const pendingId = db.insertPendingGiveaway({
    chat_id: args.chatId,
    host_tg: args.hostTg,
    nullifier: args.nullifier,
    token: config.usdc.address,
    prize: prize.toString(),
    winners: args.winners,
    rule: args.rule,
    draw_block: drawBlock.toString(),
    title: args.title,
  });
  const txs = chain.hostFundingTxs({
    token: config.usdc.address,
    prize,
    winnerCount: args.winners,
    rule: args.rule,
    entryMode: EntryMode.OffChainTap,
    drawBlock,
  });
  return { pendingId, drawBlock, prize, txs };
}
