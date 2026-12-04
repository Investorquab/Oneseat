import { Rule } from "./abi.js";

/** Pure helpers for the Telegram bot (kept separate so they are easy to test). */

/** "30m", "2h", "1d", "45s" or a bare number of seconds. */
export function parseDuration(s: string): number | null {
  const m = s.trim().match(/^(\d+)\s*(s|m|h|d)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  const secs = n * ({ s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[unit];
  return secs > 0 ? secs : null;
}

export function parseRule(s: string): number | null {
  const v = s.toLowerCase();
  if (v.startsWith("first")) return Rule.FirstN;
  if (v.startsWith("rand")) return Rule.Random;
  if (v.startsWith("split") || v.startsWith("equal")) return Rule.SplitEqually;
  return null;
}

/** "amount=0.5 winners=1 rule=random" -> { amount: "0.5", winners: "1", rule: "random" }. */
export function kv(args: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tok of args.trim().split(/\s+/)) {
    const i = tok.indexOf("=");
    if (i > 0) out[tok.slice(0, i).toLowerCase()] = tok.slice(i + 1);
  }
  return out;
}

/** Seconds -> blocks, rounded up, at least one block. */
export function durationToBlocks(seconds: number, blockTimeSeconds: number): bigint {
  const bt = blockTimeSeconds > 0 ? blockTimeSeconds : 1;
  return BigInt(Math.max(1, Math.ceil(seconds / bt)));
}

/** "/poll Question? | Opt A | Opt B [| dur=1h]" */
export function parsePollArgs(
  args: string
): { question: string; options: string[]; durationSeconds: number } | { error: string } {
  const segs = args.split("|").map((s) => s.trim()).filter(Boolean);
  if (segs.length < 3) return { error: "usage" };
  const question = segs[0];
  let durationSeconds = 3600;
  const options: string[] = [];
  for (const s of segs.slice(1)) {
    const dv = s.match(/^(?:dur|duration)=(.+)$/i);
    if (dv) {
      const d = parseDuration(dv[1]);
      if (d === null) return { error: "duration like 30m, 2h, 1d" };
      durationSeconds = d;
    } else options.push(s);
  }
  if (options.length < 2) return { error: "A poll needs at least 2 options." };
  if (options.length > 32) return { error: "A poll can have at most 32 options." };
  return { question, options, durationSeconds };
}

/** Friendly alert text for service result reasons. */
export function reasonText(reason: string, kind: "enter" | "vote"): string {
  const map: Record<string, string> = {
    not_linked: "Link your OneSeat account first: DM me /verify.",
    already_entered: "You're already entered. One seat per person.",
    already_voted: "You've already voted. One vote per person.",
    not_open: "This giveaway isn't open.",
    closed_for_entries: "Entries are closed.",
    closed: "Voting has closed.",
    not_tap_mode: kind === "enter" ? "This giveaway takes on-chain entries only." : "This poll takes on-chain votes only.",
    bad_option: "Invalid option.",
    not_member: "Join the group first to take part.",
  };
  return map[reason] ?? (kind === "enter" ? "Could not enter right now. Try again shortly." : "Could not vote right now. Try again shortly.");
}

/** Escape text for Telegram HTML parse mode. */
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function short(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr;
}
