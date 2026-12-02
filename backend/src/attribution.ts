import { codeFromRepo } from "@celo/attribution-tags";
import { config } from "./config.js";

/**
 * Resolves the ERC-8021 attribution code for this deployment.
 *
 * The hackathon issues a code on loops.house enrollment; set it as ATTRIBUTION_CODE. If a GITHUB_REPO
 * is also set, we assert the code matches the repo's derivation (the Celo Builders platform derives the
 * code from owner/repo), which catches the classic "tagged but credited to nobody" mistake.
 */
export function resolveAttributionCode(): string | undefined {
  const code = config.attributionCode;
  if (code && config.githubRepo) {
    const derived = codeFromRepo(config.githubRepo);
    if (derived !== code) {
      console.warn(
        `[attribution] ATTRIBUTION_CODE (${code}) does not match codeFromRepo(${config.githubRepo}) = ${derived}. ` +
          `If loops.house derived your code from the repo, on-chain activity may be credited to the wrong code.`
      );
    }
  }
  if (!code && config.githubRepo) return codeFromRepo(config.githubRepo);
  return code;
}

/** Logged once when the operator sends transactions without an attribution code configured. */
let warned = false;
export function warnUntagged(): void {
  if (warned) return;
  warned = true;
  console.warn(
    "[attribution] No ATTRIBUTION_CODE/GITHUB_REPO set - transactions will be UNTAGGED and cannot be " +
      "credited. Set ATTRIBUTION_CODE from your loops.house enrollment before sending mainnet transactions."
  );
}
