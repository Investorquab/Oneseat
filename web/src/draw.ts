import { keccak256, encodeAbiParameters } from "viem";

/**
 * Recompute a giveaway's winners from the fixed entrant set and the on-chain seed — the exact algorithm
 * the contract runs. If this matches the Resolved event's winners, the draw was fair and un-rolled.
 */
export function recomputeWinners(
  entrants: readonly string[],
  seed: bigint,
  rule: number,
  winnerCount: number
): string[] {
  if (rule === 2) return [...entrants]; // SplitEqually — everyone
  const count = Math.min(winnerCount, entrants.length);
  if (rule === 0) return entrants.slice(0, count); // FirstN
  // Random — partial Fisher-Yates seeded by the block hash.
  const arr = [...entrants];
  const winners: string[] = [];
  for (let i = 0; i < count; i++) {
    const h = BigInt(
      keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [seed, BigInt(i)]))
    );
    const j = i + Number(h % BigInt(arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
    winners.push(arr[i]);
  }
  return winners;
}

export function sameAddresses(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());
}
