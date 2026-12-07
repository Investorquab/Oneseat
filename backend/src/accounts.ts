import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { getAddress, isAddress, zeroAddress } from "viem";
import { config } from "./config.js";
import * as db from "./db.js";

/**
 * OneSeat Accounts: one account per real person (keyed by the Self human nullifier) that follows them
 * across the web (any device) and Telegram.
 *
 * Trust model:
 *  - OneSeat holds each account's Self agent (identity) key, encrypted at rest with AES-256-GCM under
 *    ACCOUNT_ENC_KEY. It is decrypted only in memory, only to sign the prize sweep. This is custody of
 *    the identity key, not of funds: prizes the agent wallet wins are swept to the user's own
 *    payout address.
 *  - The account key is a random 32-byte bearer token. It identifies the person and authorises entries,
 *    votes, setting the payout address and triggering a sweep to that address. It can never move funds
 *    anywhere else. The database stores only its SHA-256 (for lookup) plus an encrypted copy (so a
 *    person who verifies with Self again gets the same key back instead of a second account).
 *  - The agent key and the encrypted blobs are never returned over HTTP or logged.
 */

export interface Account {
  nullifier: string;
  agentAddress: `0x${string}`;
  agentId: string;
  payoutAddress: `0x${string}` | null;
  createdAt: number;
}

export class AccountsDisabledError extends Error {
  constructor() {
    super("ACCOUNT_ENC_KEY is not set; OneSeat Accounts are disabled");
  }
}

// ---- encryption --------------------------------------------------------------------------------

/** Parse a 32-byte key given as 64 hex chars (optionally 0x-prefixed) or base64/base64url. */
export function parseEncKey(raw: string): Buffer {
  const s = raw.trim();
  const hex = s.startsWith("0x") ? s.slice(2) : s;
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(hex)) key = Buffer.from(hex, "hex");
  else key = Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (key.length !== 32) throw new Error("ACCOUNT_ENC_KEY must be 32 bytes (64 hex chars or base64)");
  return key;
}

let _key: Buffer | undefined;
function encKey(): Buffer {
  if (!_key) {
    if (!config.accountEncKey) throw new AccountsDisabledError();
    _key = parseEncKey(config.accountEncKey);
  }
  return _key;
}

export function accountsEnabled(): boolean {
  return Boolean(config.accountEncKey);
}

const VERSION = "v1";

/** AES-256-GCM encrypt. Output: "v1:" + base64url(iv(12) | tag(16) | ciphertext). */
export function encrypt(plain: string, key: Buffer = encKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, ct]).toString("base64url")}`;
}

export function decrypt(blob: string, key: Buffer = encKey()): string {
  const [v, body] = blob.split(":");
  if (v !== VERSION || !body) throw new Error("unknown ciphertext format");
  const buf = Buffer.from(body, "base64url");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

// ---- account keys ------------------------------------------------------------------------------

export function newAccountKey(): string {
  return randomBytes(32).toString("base64url");
}

export function hashAccountKey(accountKey: string): string {
  return createHash("sha256").update(accountKey, "utf8").digest("hex");
}

const ACCOUNT_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export function looksLikeAccountKey(s: unknown): s is string {
  return typeof s === "string" && ACCOUNT_KEY_RE.test(s);
}

// ---- CRUD --------------------------------------------------------------------------------------

function toAccount(r: db.AccountRow): Account {
  return {
    nullifier: r.nullifier,
    agentAddress: getAddress(r.agent_address),
    agentId: r.agent_id,
    payoutAddress: r.payout_address ? getAddress(r.payout_address) : null,
    createdAt: r.created_at,
  };
}

/**
 * Create the account for a verified human, or return the existing one. One account per nullifier:
 * if this person already has an account, the new agent is ignored and the existing account (with its
 * original account key) is returned, so verifying again doubles as account-key recovery.
 */
export function createAccount(args: {
  nullifier: string;
  agentAddress: string;
  agentId: string;
  agentPrivateKey: string;
}): { account: Account; accountKey: string; created: boolean } {
  if (!args.nullifier || args.nullifier === "0") throw new Error("missing human nullifier");
  const existing = db.accountByNullifier(args.nullifier);
  if (existing) {
    return { account: toAccount(existing), accountKey: decrypt(existing.account_key_enc), created: false };
  }
  const accountKey = newAccountKey();
  const inserted = db.insertAccount({
    nullifier: args.nullifier,
    agent_address: getAddress(args.agentAddress),
    agent_id: args.agentId,
    agent_key_enc: encrypt(args.agentPrivateKey),
    account_key: hashAccountKey(accountKey),
    account_key_enc: encrypt(accountKey),
  });
  const row = db.accountByNullifier(args.nullifier)!;
  if (!inserted) {
    // Lost a race with a concurrent registration for the same human: return the winner.
    return { account: toAccount(row), accountKey: decrypt(row.account_key_enc), created: false };
  }
  return { account: toAccount(row), accountKey, created: true };
}

export function getAccountByKey(accountKey: string): Account | undefined {
  if (!looksLikeAccountKey(accountKey)) return undefined;
  const r = db.accountByKeyHash(hashAccountKey(accountKey));
  return r ? toAccount(r) : undefined;
}

export function getAccountByNullifier(nullifier: string): Account | undefined {
  const r = db.accountByNullifier(nullifier);
  return r ? toAccount(r) : undefined;
}

export function getAccountByAgentAddress(address: string): Account | undefined {
  const r = db.accountByAgentAddress(address);
  return r ? toAccount(r) : undefined;
}

/** Set (or clear with null) the payout address prizes are swept to. */
export function setPayout(nullifier: string, payoutAddress: string | null): Account {
  const row = db.accountByNullifier(nullifier);
  if (!row) throw new Error("no such account");
  if (payoutAddress !== null) {
    if (!isAddress(payoutAddress)) throw new Error("invalid payout address");
    const p = getAddress(payoutAddress);
    if (p === zeroAddress) throw new Error("payout address cannot be the zero address");
    if (p === getAddress(row.agent_address)) throw new Error("payout address must be your own wallet, not the agent wallet");
    db.setPayoutAddress(nullifier, p);
  } else {
    db.setPayoutAddress(nullifier, null);
  }
  return toAccount(db.accountByNullifier(nullifier)!);
}

/**
 * Decrypt the agent key in memory and hand it to `fn` (e.g. to sign the sweep). The key never leaves
 * this call; do not log or persist it.
 */
export async function withAgentKey<T>(nullifier: string, fn: (privateKey: `0x${string}`) => Promise<T>): Promise<T> {
  const row = db.accountByNullifier(nullifier);
  if (!row) throw new Error("no such account");
  const raw = decrypt(row.agent_key_enc);
  const pk = (raw.startsWith("0x") ? raw : `0x${raw}`) as `0x${string}`;
  return fn(pk);
}

// ---- Telegram links ----------------------------------------------------------------------------

/** Bind a Telegram user to the account behind `accountKey`. Returns the account, or undefined. */
export function linkTelegramAccount(tgId: string | number, accountKey: string): Account | undefined {
  const a = getAccountByKey(accountKey);
  if (!a) return undefined;
  db.linkTelegram(String(tgId), a.nullifier);
  return a;
}

// ---- One-tap Telegram linking --------------------------------------------------------------------
// The web app asks for a short-lived, single-use code and opens t.me/<bot>?start=link_<code>. The bot
// consumes the code and links that Telegram user to the account, so nobody has to paste their account key
// into Telegram. Codes live in memory only (a restart simply invalidates outstanding codes).

export const TELEGRAM_LINK_TTL_MS = 10 * 60 * 1000;
const linkCodes = new Map<string, { nullifier: string; expiresAt: number }>();

/** Create a one-time code for this account. Telegram start payloads allow [A-Za-z0-9_-], up to 64 chars. */
export function createTelegramLinkCode(nullifier: string, now = Date.now()): { code: string; expiresAt: number } {
  for (const [c, v] of linkCodes) if (v.expiresAt <= now) linkCodes.delete(c);
  const code = randomBytes(18).toString("base64url"); // 24 chars, unguessable
  const expiresAt = now + TELEGRAM_LINK_TTL_MS;
  linkCodes.set(code, { nullifier, expiresAt });
  return { code, expiresAt };
}

/** Consume a code (single use) and link the Telegram user. Undefined if unknown, used or expired. */
export function linkTelegramWithCode(tgId: string | number, code: string, now = Date.now()): Account | undefined {
  const entry = linkCodes.get(code);
  linkCodes.delete(code);
  if (!entry || entry.expiresAt <= now) return undefined;
  const a = getAccountByNullifier(entry.nullifier);
  if (!a) return undefined;
  db.linkTelegram(String(tgId), a.nullifier);
  return a;
}

export function accountForTelegram(tgId: string | number): Account | undefined {
  const n = db.nullifierForTelegram(String(tgId));
  return n ? getAccountByNullifier(n) : undefined;
}

/** Public profile for the web / bot. Never includes keys or ciphertexts. */
export function publicProfile(a: Account) {
  const p = db.participationOf(a.nullifier);
  const wins = db.winningsFor(a.nullifier);
  return {
    agentAddress: a.agentAddress,
    agentId: a.agentId,
    payoutAddress: a.payoutAddress,
    createdAt: a.createdAt,
    hasSeat: db.hasSeat(a.nullifier),
    // The giveaway ids this account has entered - the authoritative source for the "Entered" UI state.
    enteredGiveaways: db.enteredGiveawaysFor(a.nullifier),
    stats: {
      entries: p.entries,
      votes: p.votes,
      wins: wins.length,
      heldWinnings: wins.filter((w) => w.status === "held").map((w) => ({ giveawayId: w.giveaway_id, token: w.token, amount: w.amount })),
    },
    telegramLinked: db.telegramIdsFor(a.nullifier).length > 0,
  };
}

// ---- HTTP auth ---------------------------------------------------------------------------------

export const ACCOUNT_KEY_HEADER = "x-oneseat-account-key";

/** The account key from the `x-oneseat-account-key` header or the `accountKey` JSON field, if any. */
export function accountKeyFrom(req: Request): string | undefined {
  const h = req.header(ACCOUNT_KEY_HEADER);
  if (h) return h.trim();
  const b = (req.body as { accountKey?: unknown } | undefined)?.accountKey;
  return typeof b === "string" ? b.trim() : undefined;
}

export function hasAccountKey(req: Request): boolean {
  return accountKeyFrom(req) !== undefined;
}

/** Express middleware: resolve the account key to `req.account` or answer 401. */
export function requireAccount() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!accountsEnabled()) return res.status(503).json({ ok: false, reason: "accounts_disabled" });
    const key = accountKeyFrom(req);
    const account = key ? getAccountByKey(key) : undefined;
    if (!account) return res.status(401).json({ ok: false, reason: "bad_account_key" });
    (req as Request & { account?: Account }).account = account;
    next();
  };
}

export function accountOf(req: Request): Account {
  const a = (req as Request & { account?: Account }).account;
  if (!a) throw new Error("requireAccount() must run before accountOf()");
  return a;
}
