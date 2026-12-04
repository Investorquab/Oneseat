import * as db from "./db.js";
import * as chain from "./chain.js";
import { recordAccountWinnings, sweepAllHeld, type SweepChain, type SweepOutcome } from "./sweep.js";

/**
 * Event handling shared by the watcher and the Telegram bot: posts host-funded giveaways when they land
 * on-chain, records prizes won by OneSeat Accounts, and drives the non-custodial sweep.
 */

export interface GiveawayLive {
  id: number;
  chatId: string;
  title: string;
  token: string;
  prize: bigint;
  winnerCount: number;
  rule: number;
  drawBlock: bigint;
}

export interface ResolvedInfo {
  id: number;
  chatId?: string;
  seed: string;
  winners: readonly string[];
  perWinner: bigint;
  token: string;
  txHash: string;
}

export interface Notifier {
  onGiveawayLive(g: GiveawayLive): Promise<void>;
  onResolved(info: ResolvedInfo): Promise<void>;
  /** A linked account won (DM). `payoutAddress` null => it is held until they set one. */
  onWon(w: { nullifier: string; giveawayId: number; token: string; amount: bigint; payoutAddress: string | null }): Promise<void>;
  onPayoutNeeded(w: { nullifier: string; giveawayId: number; token: string; amount: bigint }): Promise<void>;
  onSwept?(s: { nullifier: string; payoutAddress: string; swept: { token: string; amount: string; tx: string }[] }): Promise<void>;
}

/** A GiveawayCreated event: post it in Telegram if it matches a pending group request. */
export function handleGiveawayCreated(ev: {
  id: bigint;
  token: string;
  prize: bigint;
  winnerCount: number;
  rule: number;
  drawBlock: bigint;
}): GiveawayLive | undefined {
  const id = Number(ev.id);
  const p = db.matchPendingGiveaway({
    id,
    token: ev.token,
    prize: ev.prize.toString(),
    winners: ev.winnerCount,
    rule: ev.rule,
    drawBlock: ev.drawBlock.toString(),
  });
  if (!p) return undefined;
  db.setChatFor("giveaway", id, p.chat_id);
  db.setGiveawayMeta(id, p.title, "Hosted from Telegram");
  return { id, chatId: p.chat_id, title: p.title, token: ev.token, prize: ev.prize, winnerCount: ev.winnerCount, rule: ev.rule, drawBlock: ev.drawBlock };
}

/** A Resolved event: record account winnings and return what to announce. */
export function handleResolved(ev: {
  id: bigint;
  seed: string;
  winners: readonly string[];
  perWinner: bigint;
  token: string;
  txHash: string;
}) {
  const id = Number(ev.id);
  const wins = recordAccountWinnings({ giveawayId: id, token: ev.token, winners: ev.winners, perWinner: ev.perWinner });
  const info: ResolvedInfo = {
    id,
    chatId: db.chatFor("giveaway", id),
    seed: ev.seed,
    winners: ev.winners,
    perWinner: ev.perWinner,
    token: ev.token,
    txHash: ev.txHash,
  };
  return { info, wins };
}

const CURSOR = "watcher:lastBlock";
const MAX_RANGE = 2_000n;
const MAX_CHUNKS_PER_TICK = 10;

/**
 * Pin the scan cursor on the first run, BEFORE the watcher sends any writes, so events produced by the
 * watcher's own first tick (e.g. a Resolved from resolveDueGiveaways) are still scanned.
 */
export async function ensureEventCursor(): Promise<void> {
  if (db.kvGet(CURSOR) !== undefined) return;
  const head = await chain.currentBlock();
  db.kvSet(CURSOR, (head > 0n ? head - 1n : 0n).toString());
}

/** Scan new giveaway events since the persisted cursor. */
export async function scanGiveawayEvents(notifier?: Notifier): Promise<void> {
  const head = await chain.currentBlock();
  const saved = db.kvGet(CURSOR);
  let from = saved ? BigInt(saved) + 1n : head; // first run: start at the head
  for (let i = 0; i < MAX_CHUNKS_PER_TICK && from <= head; i++) {
    const to = from + MAX_RANGE - 1n < head ? from + MAX_RANGE - 1n : head;
    const { created, resolved } = await chain.giveawayEvents(from, to);

    for (const log of created) {
      const a = log.args;
      const live = handleGiveawayCreated({
        id: a.id!,
        token: a.token!,
        prize: a.prize!,
        winnerCount: Number(a.winnerCount),
        rule: Number(a.rule),
        drawBlock: BigInt(a.drawBlock!),
      });
      if (live && notifier) await notifier.onGiveawayLive(live).catch((e) => console.error("[notify] live:", e?.message ?? e));
    }

    for (const log of resolved) {
      const a = log.args;
      const g = await chain.getGiveaway(a.id!);
      const { info, wins } = handleResolved({
        id: a.id!,
        seed: a.seed!,
        winners: a.winners ?? [],
        perWinner: a.perWinner ?? 0n,
        token: g.token,
        txHash: log.transactionHash ?? "",
      });
      if (!notifier) continue;
      await notifier.onResolved(info).catch((e) => console.error("[notify] resolved:", e?.message ?? e));
      for (const w of wins) {
        const acct = db.accountByNullifier(w.nullifier);
        await notifier
          .onWon({ nullifier: w.nullifier, giveawayId: info.id, token: info.token, amount: BigInt(w.amount), payoutAddress: acct?.payout_address ?? null })
          .catch(() => undefined);
      }
    }

    db.kvSet(CURSOR, to.toString());
    from = to + 1n;
  }
}

/**
 * Sweep step: move held prizes to payout addresses; nudge (once) the people who have not set one.
 */
export async function runSweeps(sweepChain: SweepChain, notifier?: Notifier): Promise<SweepOutcome[]> {
  const outcomes = await sweepAllHeld(sweepChain);
  for (const o of outcomes) {
    if (o.status === "swept") {
      console.log(`[sweep] swept ${o.swept.length} token(s) for an account to its payout address`);
      if (notifier?.onSwept) await notifier.onSwept({ nullifier: o.nullifier, payoutAddress: o.payoutAddress, swept: o.swept }).catch(() => undefined);
    } else if (o.status === "no_payout") {
      for (const w of o.held.filter((h) => !h.notified)) {
        if (!notifier) break; // keep it un-notified until a notifier (the bot) is running
        await notifier.onPayoutNeeded({ nullifier: w.nullifier, giveawayId: w.giveaway_id, token: w.token, amount: BigInt(w.amount) }).catch(() => undefined);
        db.markWinningNotified(w.giveaway_id, w.nullifier);
      }
    } else if (o.status === "error") {
      console.error(`[sweep] failed: ${o.reason}`);
    }
  }
  return outcomes;
}
