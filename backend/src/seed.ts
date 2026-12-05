import { config } from "./config.js";
import * as service from "./service.js";

/**
 * Seed a few giveaways and a poll from the operator wallet, so a fresh deployment has content to show
 * and the "Verify a draw" page has something to recompute. Operator-funded, off-chain-tap mode.
 *
 * Needs OPERATOR_PRIVATE_KEY, GIVEAWAY_ADDRESS, POLL_ADDRESS set, and the operator funded with a little
 * USDC (for prizes) and CELO (gas). Keep amounts tiny.
 *
 * Run: pnpm --filter @oneseat/backend exec tsx src/seed.ts
 */
async function main() {
  if (!config.giveawayAddress || !config.pollAddress || !config.operatorPrivateKey) {
    throw new Error("Set GIVEAWAY_ADDRESS, POLL_ADDRESS and OPERATOR_PRIVATE_KEY first.");
  }
  console.log(`Seeding OneSeat on ${config.network}...`);

  // Prizes are funded in USDT (the operator holds some), kept separate from the USDC x402 join token.
  // Both are 6-decimal dollar stablecoins; the giveaway contract stores the token per prize.
  const prizeToken = config.stables?.USDT ?? config.usdc;
  const sym = config.stables?.USDT ? "USDT" : config.usdc.name;

  const g1 = await service.hostGiveaway({
    prize: "0.3",
    winners: 1,
    rule: "random",
    drawIn: 2000,
    title: "Launch raffle",
    token: prizeToken,
  });
  console.log(`  giveaway #${g1.id} (random, 0.3 ${sym})  tx ${g1.tx}`);

  const g2 = await service.hostGiveaway({
    prize: "0.4",
    winners: 3,
    rule: "split",
    drawIn: 2000,
    title: "Community split",
    token: prizeToken,
  });
  console.log(`  giveaway #${g2.id} (split, 3 winners, 0.4 ${sym})  tx ${g2.tx}`);

  const p1 = await service.hostPoll({
    question: "What should OneSeat add next?",
    options: ["Allowlist mints", "Recurring giveaways", "Agent leaderboard"],
    closeIn: 20000,
  });
  console.log(`  poll #${p1.id} (3 options)  tx ${p1.tx}`);

  console.log("Done. Verified people can now join and enter/vote via the API or example agent.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
