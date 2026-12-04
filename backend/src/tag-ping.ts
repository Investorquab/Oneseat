import { operator, operatorAddress, waitForTx } from "./chain.js";
import { config } from "./config.js";
import { resolveAttributionCode } from "./attribution.js";

/**
 * Send one tiny, ERC-8021-tagged transaction from the operator wallet (a 0-value self-send). Its only
 * purpose is to put your attribution tag on-chain so loops.house's "Tag seen on-chain" check ticks.
 *
 * Run on MAINNET (loops.house checks mainnet):
 *   NETWORK=mainnet pnpm --filter @oneseat/backend exec tsx src/tag-ping.ts
 *
 * Needs OPERATOR_PRIVATE_KEY, ATTRIBUTION_CODE and a little CELO for gas.
 */
async function main() {
  const code = resolveAttributionCode();
  if (!code) throw new Error("Set ATTRIBUTION_CODE first, or the transaction will be untagged.");
  if (!config.operatorPrivateKey) throw new Error("Set OPERATOR_PRIVATE_KEY first.");

  const addr = operatorAddress();
  console.log(`Network: ${config.network}  wallet: ${addr}  tag: ${code}`);
  console.log("Sending a tagged 0-value self-transaction...");

  const op = operator() as any;
  const hash: `0x${string}` = await op.sendTransaction({
    account: op.account,
    chain: config.chain,
    to: addr,
    value: 0n,
    ...(config.feeCurrency ? { feeCurrency: config.feeCurrency } : {}),
  });
  console.log(`tx: ${hash}`);
  await waitForTx(hash);
  console.log("Confirmed. Paste this hash into the loops.house 'Verify tag' box (or hit 'Find it').");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
