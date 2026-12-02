import * as db from "./db.js";
import * as service from "./service.js";
import { config } from "./config.js";

/**
 * Background loop: commits pending tap entries/votes on-chain and resolves giveaways whose draw block
 * has passed. All writes carry the ERC-8021 attribution tag (via the operator wallet client).
 *
 * Needs the operator key + contract addresses; it no-ops quietly when those are missing (e.g. during
 * local API-only runs), so the API still serves reads and the join flow.
 */
export function startWatcher(intervalMs = 15_000): () => void {
  if (!config.operatorPrivateKey || !config.giveawayAddress) {
    console.warn("[watcher] disabled: set OPERATOR_PRIVATE_KEY, GIVEAWAY_ADDRESS, POLL_ADDRESS to enable");
    return () => undefined;
  }

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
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
