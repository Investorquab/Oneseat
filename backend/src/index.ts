import { config, x402Live } from "./config.js";
import { createApp } from "./api.js";
import { createBot } from "./bot.js";
import { startWatcher } from "./watcher.js";
import { resolveAttributionCode } from "./attribution.js";
import { accountsEnabled } from "./accounts.js";

function banner() {
  console.log("-".repeat(60));
  console.log(`OneSeat backend - network: ${config.network} (chainId ${config.chainId})`);
  console.log(`Self registry:   ${config.selfRegistry}`);
  console.log(`Giveaway:        ${config.giveawayAddress ?? "(not set)"}`);
  console.log(`Poll:            ${config.pollAddress ?? "(not set)"}`);
  console.log(`x402 join:       ${x402Live ? `LIVE → ${config.x402Facilitator}` : "DEV (no settlement; set X402_API_KEY + X402_PAY_TO)"}`);
  console.log(`Attribution tag: ${resolveAttributionCode() ?? "(none - set ATTRIBUTION_CODE)"}`);
  console.log(`Accounts:        ${accountsEnabled() ? "enabled" : "disabled (set ACCOUNT_ENC_KEY)"}`);
  console.log("-".repeat(60));
}

async function main() {
  banner();

  const app = createApp();
  app.listen(config.port, () => console.log(`[api] listening on :${config.port}`));

  const tg = createBot();
  const stopWatcher = startWatcher(15_000, tg?.notifier);
  const bot = tg?.bot;
  if (bot) {
    // allowed_updates replaces the default set, so list every kind the bot uses. chat_member (needed for
    // the private-giveaway membership snapshot) is NOT in the default set and the bot must be a group admin.
    void bot.start({
      allowed_updates: ["message", "edited_message", "callback_query", "my_chat_member", "chat_member"],
      onStart: (me) => console.log(`[bot] @${me.username} started`),
    });
  }

  const shutdown = () => {
    console.log("\nshutting down…");
    stopWatcher();
    void bot?.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
