import * as accounts from "./accounts.js";
import * as db from "./db.js";

/**
 * Non-custodial winnings sweep.
 *
 * Giveaways pay the entrant address, which for a OneSeat Account is its Self agent wallet (OneSeat
 * holds that identity key). To keep funds non-custodial, every prize the agent wallet receives is swept
 * to the account's own payout address as soon as one is set. The sweep can only ever send to the
 * payout address; nothing else in OneSeat signs with the agent key.
 *
 * The chain side is injected so the logic can be tested without a node.
 */

export interface SweepChain {
  tokenBalance(token: `0x${string}`, owner: `0x${string}`): Promise<bigint>;
  /**
   * Make sure the agent wallet can pay gas for transferring `amount` of `token` to `to`. In CELO mode
   * the operator drips just enough CELO and this returns 0n. In fee-currency mode it returns the token
   * amount to hold back for the fee.
   */
  prepareGas(agent: `0x${string}`, token: `0x${string}`, to: `0x${string}`, amount: bigint): Promise<bigint>;
  /** Signed by the agent key, carries the ERC-8021 attribution tag. */
  transferToken(privateKey: `0x${string}`, token: `0x${string}`, to: `0x${string}`, amount: bigint): Promise<`0x${string}`>;
  waitForTx(hash: `0x${string}`): Promise<unknown>;
}

export interface SweptToken {
  token: string;
  amount: string;
  tx: string;
}

export type SweepOutcome =
  | { nullifier: string; status: "swept"; payoutAddress: string; swept: SweptToken[] }
  | { nullifier: string; status: "nothing" }
  | { nullifier: string; status: "no_payout"; held: db.WinningRow[] }
  | { nullifier: string; status: "error"; reason: string; swept: SweptToken[] };

const lc = (s: string) => s.toLowerCase();
const inFlight = new Set<string>();

/**
 * Sweep everything an account's agent wallet holds in the tokens it has won (plus `extraTokens`) to
 * its payout address. Marks the matching held winnings as swept. One sweep per account at a time.
 */
export async function sweepAccount(
  nullifier: string,
  chain: SweepChain,
  extraTokens: string[] = []
): Promise<SweepOutcome> {
  if (inFlight.has(nullifier)) return { nullifier, status: "error", reason: "sweep_in_progress", swept: [] };
  inFlight.add(nullifier);
  try {
    return await sweepAccountInner(nullifier, chain, extraTokens);
  } finally {
    inFlight.delete(nullifier);
  }
}

async function sweepAccountInner(nullifier: string, chain: SweepChain, extraTokens: string[]): Promise<SweepOutcome> {
  const account = accounts.getAccountByNullifier(nullifier);
  if (!account) return { nullifier, status: "error", reason: "no_account", swept: [] };
  const held = db.heldWinnings(nullifier);
  const tokens = [...new Set([...held.map((w) => lc(w.token)), ...extraTokens.map(lc)])] as `0x${string}`[];
  if (tokens.length === 0) return { nullifier, status: "nothing" };
  if (!account.payoutAddress) {
    return held.length > 0 ? { nullifier, status: "no_payout", held } : { nullifier, status: "nothing" };
  }

  const payout = account.payoutAddress;
  const swept: SweptToken[] = [];
  try {
    for (const token of tokens) {
      const balance = await chain.tokenBalance(token, account.agentAddress);
      const hadHeld = held.some((w) => lc(w.token) === token);
      if (balance === 0n) {
        // Nothing left to move (already swept or never arrived): stop tracking it as held.
        if (hadHeld) db.markWinningsSwept(nullifier, token, "none");
        continue;
      }
      const reserve = await chain.prepareGas(account.agentAddress, token, payout, balance);
      const amount = balance - reserve;
      if (amount <= 0n) continue; // too small to cover the fee; try again later
      const tx = await accounts.withAgentKey(nullifier, (pk) => chain.transferToken(pk, token, payout, amount));
      await chain.waitForTx(tx);
      db.markWinningsSwept(nullifier, token, tx);
      swept.push({ token, amount: amount.toString(), tx });
    }
  } catch (e) {
    return { nullifier, status: "error", reason: (e as { shortMessage?: string })?.shortMessage || String((e as Error)?.message ?? e), swept };
  }
  return swept.length > 0 ? { nullifier, status: "swept", payoutAddress: payout, swept } : { nullifier, status: "nothing" };
}

/** Sweep every account that has held winnings (the watcher step). */
export async function sweepAllHeld(chain: SweepChain): Promise<SweepOutcome[]> {
  const nullifiers = [...new Set(db.heldWinnings().map((w) => w.nullifier))];
  const out: SweepOutcome[] = [];
  for (const n of nullifiers) out.push(await sweepAccount(n, chain));
  return out;
}

/**
 * Record the prizes a resolved giveaway paid to account agent wallets. Returns the new winnings (one
 * per account) so the caller can notify the winners.
 */
export function recordAccountWinnings(args: {
  giveawayId: number;
  token: string;
  winners: readonly string[];
  perWinner: bigint;
}): { nullifier: string; agentAddress: string; amount: string }[] {
  const out: { nullifier: string; agentAddress: string; amount: string }[] = [];
  if (args.perWinner === 0n) return out;
  for (const w of args.winners) {
    const a = accounts.getAccountByAgentAddress(w);
    if (!a) continue; // an x402 agent or other entrant: it holds its own key
    if (db.recordWinning(args.giveawayId, a.nullifier, args.token, args.perWinner.toString())) {
      out.push({ nullifier: a.nullifier, agentAddress: a.agentAddress, amount: args.perWinner.toString() });
    }
  }
  return out;
}
