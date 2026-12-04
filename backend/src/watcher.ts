import * as db from "./db.js";
import * as service from "./service.js";
import { config } from "./config.js";
import { accountsEnabled } from "./accounts.js";
import { liveSweepChain } from "./chain.js";
import { scanGiveawayEvents, runSweeps, ensureEventCursor, type Notifier } from "./events.js";

/**
 * Background loop: commits pending tap entries/votes on-chain, resolves giveaways whose draw block
 * has passed, scans giveaway events (to post host-funded giveaways and record account winnings) and
 * sweeps account winnings to their payout addresses. All writes carry the ERC-8021 attribution tag.
 *
 * Needs the operator key + contract addresses; it no-ops quietly when those are missing (e.g. during
 * local API-only runs), so the API still serves reads and the join flow.
 */
export function startWatcher(intervalMs = 15_000, notifier?: Notifier): () => void {
  if (!config.operatorPrivateKey || !config.giveawayAddress) {
    console.warn("[watcher] disabled: set OPERATOR_PRIVATE_KEY, GIVEAWAY_ADDRESS, POLL_ADDRESS to enable");
    return () => undefined;
  }

  const sweepChain = liveSweepChain();
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await ensureEventCursor();
      for (const id of db.giveawaysWithPendingEntries()) {
        const r = await service.flushEntries(id).catch((e) => ({ ok: false, reason: String(e) }));
        if (r.ok && (r as any).committed > 0) console.log(`[watcher] committed entries for giveaway ${id}: ${(r as any).tx}`);
      }
      if (config.pollAddress) {
        for (const id of db.pollsWithPendingVotes()) {
          const r = await service.flushVotes(id).catch((e) => ({ ok: false, reason: String(e) }));
          if (r.ok && (r as any).committed > 0) console.log(`[watcher] committed votes for poll ${id}: ${(r as any).tx}`);
        }
      }
      const resolved = await service.resolveDueGiveaways().catch(() => [] as number[]);
      for (const id of resolved) console.log(`[watcher] resolved giveaway ${id}`);

      // Post host-funded giveaways, record account winnings, then sweep them to payout addresses.
      await scanGiveawayEvents(notifier).catch((e) => console.error("[watcher] event scan:", e?.shortMessage ?? e?.message ?? e));
      if (accountsEnabled()) {
        await runSweeps(sweepChain, notifier).catch((e) => console.error("[watcher] sweep:", e?.shortMessage ?? e?.message ?? e));
      }
    } catch (e) {
      console.error("[watcher] error:", e);
    } finally {
      running = false;
    }
  };

  const handle = setInterval(tick, intervalMs);
  void tick();
  return () => clearInterval(handle);
}
