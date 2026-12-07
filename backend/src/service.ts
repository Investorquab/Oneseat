import { parseUnits, verifyMessage } from "viem";
import { randomBytes } from "node:crypto";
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

/** The seat held by this human, if any (one per nullifier, shared by every agent the person runs). */
export function seatOf(nullifier: string): db.Seat | undefined {
  return db.getSeat(nullifier);
}

/** True if this human already entered this giveaway (one entry per person, across all their agents). */
export function hasEntered(giveawayId: number, nullifier: string): boolean {
  return db.entryOf(giveawayId, nullifier);
}

/** Backfill a seat's x402 join tx once settlement is known (the exact flow settles after the handler). */
export function recordJoinTx(nullifier: string, tx: string): void {
  db.setSeatJoinTx(nullifier, tx);
}

const ZERO = "0x0000000000000000000000000000000000000000";
function newJoinToken(): string {
  return randomBytes(16).toString("base64url");
}
/** The canonical message a giveaway host signs to register its visibility and title with the backend. */
export function giveawayMetaMessage(id: number, visibility: "public" | "private"): string {
  return `OneSeat: register giveaway #${id} as ${visibility}`;
}

/**
 * The on-chain host of a giveaway sets its title/description and makes it public or private, proven by a
 * wallet signature over {@link giveawayMetaMessage}. A private giveaway gets a one-time share token (the
 * link secret); going public clears it. Only the host (g.host) can do this.
 */
export async function setGiveawayVisibility(args: {
  id: number;
  address: `0x${string}`;
  signature: `0x${string}`;
  title?: string;
  description?: string;
  visibility: "public" | "private";
}): Promise<{ ok: true; visibility: "public" | "private"; joinToken?: string } | { ok: false; reason: string }> {
  const g = await chain.getGiveaway(BigInt(args.id));
  if (!g || g.host.toLowerCase() === ZERO) return { ok: false, reason: "no_giveaway" };
  if (g.host.toLowerCase() !== args.address.toLowerCase()) return { ok: false, reason: "not_host" };
  const valid = await verifyMessage({
    address: args.address,
    message: giveawayMetaMessage(args.id, args.visibility),
    signature: args.signature,
  });
  if (!valid) return { ok: false, reason: "bad_signature" };
  const existing = db.getGiveawayMeta(args.id);
  let joinToken = existing?.joinToken ?? null;
  if (args.visibility === "private") joinToken = joinToken ?? newJoinToken();
  else joinToken = null;
  const block = await chain.currentBlock();
  db.setGiveawayMeta(
    args.id,
    (args.title ?? existing?.title ?? `Giveaway #${args.id}`).slice(0, 120),
    (args.description ?? existing?.description ?? "").slice(0, 400),
    { visibility: args.visibility, joinToken, host: args.address, createdBlock: Number(block) }
  );
  return { ok: true, visibility: args.visibility, joinToken: joinToken ?? undefined };
}

/** The on-chain host of a poll sets its question and option labels, proven by a wallet signature. */
export async function setPollMetaSigned(args: {
  id: number;
  address: `0x${string}`;
  signature: `0x${string}`;
  question: string;
  options: string[];
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const options = args.options.map((o) => o.trim()).filter(Boolean);
  if (options.length < 2 || options.length > 32) return { ok: false, reason: "need 2-32 options" };
  const p = await chain.getPoll(BigInt(args.id));
  if (!p || p.host.toLowerCase() === ZERO) return { ok: false, reason: "no_poll" };
  if (Number(p.numOptions) !== options.length) return { ok: false, reason: "option_count_mismatch" };
  if (p.host.toLowerCase() !== args.address.toLowerCase()) return { ok: false, reason: "not_host" };
  const valid = await verifyMessage({ address: args.address, message: `OneSeat: register poll #${args.id}`, signature: args.signature });
  if (!valid) return { ok: false, reason: "bad_signature" };
  db.setPollMeta(args.id, args.question.slice(0, 200), options.map((o) => o.slice(0, 80)));
  return { ok: true };
}

// ---- Enter a giveaway (off-chain tap) ----------------------------------------------------------

/**
 * Participation options. The x402 agent path requires a paid seat; OneSeat Accounts (Self-verified at
 * registration, one per nullifier) take part without one, so they pass `requireSeat: false`.
 */
export interface ParticipateOpts {
  requireSeat?: boolean;
  /** For a private giveaway, the secret join token from the share link; required to enter. */
  joinToken?: string;
}

/** The acting agent for a OneSeat Account: its nullifier plus the agent wallet the operator commits. */
export function actingFromAccount(a: { nullifier: string; agentAddress: `0x${string}`; agentId: string }): ActingAgent {
  return { nullifier: a.nullifier, address: a.agentAddress, agentId: a.agentId };
}

export async function enterGiveaway(giveawayId: number, agent: ActingAgent, opts: ParticipateOpts = {}): Promise<Result> {
  if ((opts.requireSeat ?? true) && !db.hasSeat(agent.nullifier)) return { ok: false, reason: "no_seat" };
  // Private giveaways are link-gated: the entrant must present the secret join token from the share link.
  const meta = db.getGiveawayMeta(giveawayId);
  if (meta?.visibility === "private" && (!opts.joinToken || opts.joinToken !== meta.joinToken)) {
    return { ok: false, reason: "private" };
  }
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
  db.markEntriesCommitted(giveawayId, tx, pending.map((p) => p.nullifier));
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
  db.markVotesCommitted(pollId, tx, pending.map((p) => p.nullifier));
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
    // Visibility only (never the join token): the web hides private giveaways from the public list.
    visibility: meta?.visibility ?? "public",
    // The resolved draw (seed + winners), recorded by the watcher, so the web verifies without scanning logs.
    resolved: db.getGiveawayResult(id) ?? null,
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
  const c = db.decisionCounts();
  return {
    seats: db.seatCount(),
    accounts: db.accountCount(),
    network: config.network,
    served: c.served,
    turnedAway: c.turnedAway,
    paymentRequired: c.paymentRequired,
    refused: c.refused,
  };
}

// ---- Proof: the public record that OneSeat actually turns bots away and serves verified humans -----

/** Record a gate decision. Wrapped so a logging hiccup can never break the request it describes. */
export function logDecision(d: db.DecisionInput): void {
  try {
    db.recordDecision(d);
  } catch (e) {
    console.error("[decision] record failed:", (e as Error).message);
  }
}

const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** A privacy-safe view of one decision for the public proof feed (no passport data, no raw nullifier). */
function publicDecision(r: db.DecisionRow, teamNullifiers: Set<string> = new Set()) {
  return {
    team: r.nullifier != null && teamNullifiers.has(r.nullifier),
    action: r.action,
    itemId: r.item_id,
    outcome: r.outcome,
    status: r.status,
    channel: r.channel,
    subject: r.address ? shortAddr(r.address) : "unverified caller",
    tx: r.tx,
    reason: r.reason,
    at: r.created_at,
  };
}

/** Headline counts + a recent feed of accept/reject decisions for the /proof page. */
export function proof() {
  const c = db.decisionCounts();
  const split = db.teamSplit(config.teamAddresses);
  return {
    network: config.network,
    // Served humans and x402 payments, split into the team's own and independent people (by human
    // nullifier, so a teammate's second agent still counts as team).
    split: { humans: split.humans, x402Payments: split.x402Payments },
    totals: {
      humansServed: c.humansServed,
      seats: db.seatCount(),
      served: c.served,
      turnedAway: c.turnedAway,
      paymentRequired: c.paymentRequired,
      refused: c.refused,
      total: c.total,
    },
    recent: db.recentDecisions(40).map((r) => publicDecision(r, split.teamNullifiers)),
  };
}

/** Per-giveaway fairness report: who was served, who was turned away, and the draw proof. */
export async function giveawayProof(id: number) {
  const g = await giveawayView(id);
  const rows = db.decisionsForGiveaway(id, 100);
  const tally = { served: 0, turnedAway: 0, paymentRequired: 0, refused: 0 };
  for (const r of rows) {
    if (r.outcome === "served") tally.served++;
    else if (r.outcome === "turned_away") tally.turnedAway++;
    else if (r.outcome === "payment_required") tally.paymentRequired++;
    else tally.refused++;
  }
  return {
    id,
    title: g.title ?? `Giveaway #${id}`,
    state: g.state,
    entrantCount: g.entrantCount,
    resolved: g.resolved,
    tally,
    recent: rows.slice(0, 20).map((r) => publicDecision(r, db.teamSplit(config.teamAddresses).teamNullifiers)),
  };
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
  visibility?: "public" | "private";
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
    visibility: args.visibility ?? "public",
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
