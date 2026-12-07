import Database from "better-sqlite3";
import { config } from "./config.js";

const db = new Database(config.databasePath);
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS seats (
  nullifier   TEXT PRIMARY KEY,   -- the Self human nullifier (one seat per real person)
  address     TEXT NOT NULL,      -- the agent wallet used at activation
  agent_id    TEXT NOT NULL,
  join_tx     TEXT,               -- x402 settlement tx hash (if available)
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS giveaway_meta (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS poll_meta (
  id            INTEGER PRIMARY KEY,
  question      TEXT NOT NULL,
  options_json  TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tap_entries (
  giveaway_id INTEGER NOT NULL,
  nullifier   TEXT NOT NULL,
  address     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'committed'
  tx          TEXT,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (giveaway_id, nullifier)
);

CREATE TABLE IF NOT EXISTS tap_votes (
  poll_id     INTEGER NOT NULL,
  nullifier   TEXT NOT NULL,
  address     TEXT NOT NULL,
  option      INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',
  tx          TEXT,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (poll_id, nullifier)
);

-- OneSeat Accounts: one per real person (Self human nullifier). The agent key is AES-256-GCM encrypted;
-- account_key holds the SHA-256 of the bearer login token (the token itself is never stored in clear).
CREATE TABLE IF NOT EXISTS accounts (
  nullifier       TEXT PRIMARY KEY,
  agent_address   TEXT NOT NULL,
  agent_id        TEXT NOT NULL,
  agent_key_enc   TEXT NOT NULL,
  account_key     TEXT NOT NULL UNIQUE,
  account_key_enc TEXT NOT NULL,
  payout_address  TEXT,
  created_at      INTEGER NOT NULL
);

-- Telegram user -> account link (several Telegram ids may point at the same person).
CREATE TABLE IF NOT EXISTS tg_links (
  tg_id      TEXT PRIMARY KEY,
  nullifier  TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Host-funded giveaways prepared from a Telegram group, waiting for the host's createGiveaway tx.
CREATE TABLE IF NOT EXISTS pending_giveaways (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id     TEXT NOT NULL,
  host_tg     TEXT NOT NULL,
  nullifier   TEXT NOT NULL,
  token       TEXT NOT NULL,
  prize       TEXT NOT NULL,
  winners     INTEGER NOT NULL,
  rule        INTEGER NOT NULL,
  draw_block  TEXT NOT NULL,
  title       TEXT NOT NULL,
  matched_id  INTEGER,
  created_at  INTEGER NOT NULL
);

-- Where to announce a giveaway / poll in Telegram.
CREATE TABLE IF NOT EXISTS chat_links (
  kind       TEXT NOT NULL,      -- 'giveaway' | 'poll'
  item_id    INTEGER NOT NULL,
  chat_id    TEXT NOT NULL,
  PRIMARY KEY (kind, item_id)
);

-- Prizes won by account agent wallets, swept to the account's payout address.
CREATE TABLE IF NOT EXISTS winnings (
  giveaway_id INTEGER NOT NULL,
  nullifier   TEXT NOT NULL,
  token       TEXT NOT NULL,
  amount      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'held',   -- 'held' | 'swept'
  tx          TEXT,
  notified    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (giveaway_id, nullifier)
);

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
`);

// Migrations: add columns to existing tables without dropping data.
function addColumn(table: string, col: string, def: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
// Private vs public giveaways: visibility + a secret join token (link-gated), the on-chain host that set
// it, and (for Telegram-private ones) the group it belongs to and the block it was created at (for the
// membership snapshot that keeps a brand-new member out).
addColumn("giveaway_meta", "visibility", "TEXT NOT NULL DEFAULT 'public'");
addColumn("giveaway_meta", "join_token", "TEXT");
addColumn("giveaway_meta", "host", "TEXT");
addColumn("giveaway_meta", "tg_chat_id", "TEXT");
addColumn("giveaway_meta", "created_block", "INTEGER");
addColumn("pending_giveaways", "visibility", "TEXT NOT NULL DEFAULT 'public'");

// Telegram membership snapshot: when the bot sees a user join a group, record it. A private giveaway can
// then refuse anyone whose join is later than the giveaway, so a brand-new member cannot slip in.
db.exec(`
CREATE TABLE IF NOT EXISTS tg_joins (
  chat_id   TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
-- Resolved giveaway draws, recorded by the watcher so the web never has to scan event logs itself.
CREATE TABLE IF NOT EXISTS giveaway_results (
  id           INTEGER PRIMARY KEY,
  seed         TEXT NOT NULL,
  winners_json TEXT NOT NULL,
  per_winner   TEXT NOT NULL,
  tx           TEXT,
  resolved_at  INTEGER NOT NULL
);
-- Gate decisions: every join / enter / vote attempt and how OneSeat answered it. This is the public
-- "proof it works" record - it shows the Self gate turning unverified callers away (401), the x402 paywall
-- metering the rest (402), and verified+paid requests being served (2xx). No passport data is ever stored
-- (OneSeat only ever receives a human nullifier); /api/proof exposes only a short, redacted subject.
CREATE TABLE IF NOT EXISTS decisions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  action     TEXT NOT NULL,       -- 'join' | 'enter' | 'vote'
  item_id    INTEGER,             -- giveaway / poll id (NULL for join)
  outcome    TEXT NOT NULL,       -- 'served' | 'turned_away' | 'payment_required' | 'refused'
  status     INTEGER NOT NULL,    -- HTTP status code
  channel    TEXT NOT NULL,       -- 'agent' (Self-signed) | 'web' (account key)
  nullifier  TEXT,                -- subject human nullifier, if the request was verified
  address    TEXT,                -- subject agent wallet, if known
  agent_id   TEXT,
  tx         TEXT,                -- x402 settlement tx hash, if one settled
  reason     TEXT,                -- short machine reason for a refusal
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decisions_created ON decisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_decisions_item ON decisions(action, item_id);
`);

const now = () => Date.now();

const _recordTgJoin = db.prepare(
  "INSERT INTO tg_joins (chat_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT(chat_id, user_id) DO UPDATE SET joined_at = excluded.joined_at"
);
const _tgJoinedAt = db.prepare("SELECT joined_at FROM tg_joins WHERE chat_id = ? AND user_id = ?");
/** Record (or refresh) when the bot saw a user join a group. */
export function recordTgJoin(chatId: string, userId: string): void {
  _recordTgJoin.run(chatId, userId, now());
}
/** When the bot last saw this user join the group, if ever. */
export function tgJoinedAt(chatId: string, userId: string): number | undefined {
  const r = _tgJoinedAt.get(chatId, userId) as { joined_at: number } | undefined;
  return r?.joined_at;
}

// ---- seats -------------------------------------------------------------------------------------
const _insertSeat = db.prepare(
  "INSERT OR IGNORE INTO seats (nullifier, address, agent_id, join_tx, created_at) VALUES (?, ?, ?, ?, ?)"
);
const _getSeat = db.prepare("SELECT * FROM seats WHERE nullifier = ?");
const _countSeats = db.prepare("SELECT COUNT(*) AS c FROM seats");
// Backfill the x402 settlement tx after it is known. The exact payment flow settles AFTER the route
// handler, so the join handler cannot see the tx when it records the seat; a response-finish hook calls
// this once the PAYMENT-RESPONSE header is set. Only fills an empty slot, so it never overwrites a real tx.
const _setSeatJoinTx = db.prepare(
  "UPDATE seats SET join_tx = ? WHERE nullifier = ? AND (join_tx IS NULL OR join_tx = '')"
);

export interface Seat {
  nullifier: string;
  address: string;
  agent_id: string;
  join_tx: string | null;
  created_at: number;
}

export function recordSeat(nullifier: string, address: string, agentId: string, joinTx?: string): Seat {
  _insertSeat.run(nullifier, address, agentId, joinTx ?? null, now());
  return _getSeat.get(nullifier) as Seat;
}
export function getSeat(nullifier: string): Seat | undefined {
  return _getSeat.get(nullifier) as Seat | undefined;
}
export function setSeatJoinTx(nullifier: string, joinTx: string): void {
  _setSeatJoinTx.run(joinTx, nullifier);
}
export function hasSeat(nullifier: string): boolean {
  return !!getSeat(nullifier);
}
export function seatCount(): number {
  return (_countSeats.get() as { c: number }).c;
}

// ---- meta --------------------------------------------------------------------------------------
const _upsertGiveawayMeta = db.prepare(`
  INSERT INTO giveaway_meta (id, title, description, visibility, join_token, host, tg_chat_id, created_block, created_at)
  VALUES (@id, @title, @description, @visibility, @join_token, @host, @tg_chat_id, @created_block, @created_at)
  ON CONFLICT(id) DO UPDATE SET
    title = excluded.title, description = excluded.description, visibility = excluded.visibility,
    join_token = excluded.join_token, host = excluded.host, tg_chat_id = excluded.tg_chat_id,
    created_block = excluded.created_block
`);
const _getGiveawayMeta = db.prepare("SELECT * FROM giveaway_meta WHERE id = ?");
const _upsertPollMeta = db.prepare(
  "INSERT OR REPLACE INTO poll_meta (id, question, options_json, created_at) VALUES (?, ?, ?, ?)"
);
const _getPollMeta = db.prepare("SELECT * FROM poll_meta WHERE id = ?");

export type Visibility = "public" | "private";
export interface GiveawayMeta {
  title: string;
  description: string;
  visibility: Visibility;
  joinToken: string | null;
  host: string | null;
  tgChatId: string | null;
  createdBlock: number | null;
  createdAt: number;
}

export function setGiveawayMeta(
  id: number,
  title: string,
  description = "",
  access: Partial<Pick<GiveawayMeta, "visibility" | "joinToken" | "host" | "tgChatId" | "createdBlock">> = {}
) {
  _upsertGiveawayMeta.run({
    id,
    title,
    description,
    visibility: access.visibility ?? "public",
    join_token: access.joinToken ?? null,
    host: access.host ?? null,
    tg_chat_id: access.tgChatId ?? null,
    created_block: access.createdBlock ?? null,
    created_at: now(),
  });
}
export function getGiveawayMeta(id: number): GiveawayMeta | undefined {
  const r = _getGiveawayMeta.get(id) as any;
  if (!r) return undefined;
  return {
    title: r.title,
    description: r.description ?? "",
    visibility: (r.visibility || "public") as Visibility,
    joinToken: (r.join_token ?? null) as string | null,
    host: (r.host ?? null) as string | null,
    tgChatId: (r.tg_chat_id ?? null) as string | null,
    createdBlock: (r.created_block ?? null) as number | null,
    createdAt: Number(r.created_at ?? 0),
  };
}
const _setGiveawayResult = db.prepare(
  "INSERT OR REPLACE INTO giveaway_results (id, seed, winners_json, per_winner, tx, resolved_at) VALUES (?, ?, ?, ?, ?, ?)"
);
const _getGiveawayResult = db.prepare("SELECT * FROM giveaway_results WHERE id = ?");
export interface GiveawayResultRow {
  seed: string;
  winners: string[];
  perWinner: string;
  tx: string | null;
}
export function setGiveawayResult(id: number, seed: string, winners: readonly string[], perWinner: string, tx: string | null): void {
  _setGiveawayResult.run(id, seed, JSON.stringify(winners), perWinner, tx ?? null, now());
}
export function getGiveawayResult(id: number): GiveawayResultRow | undefined {
  const r = _getGiveawayResult.get(id) as any;
  if (!r) return undefined;
  return { seed: r.seed, winners: JSON.parse(r.winners_json), perWinner: r.per_winner, tx: r.tx ?? null };
}

export function setPollMeta(id: number, question: string, options: string[]) {
  _upsertPollMeta.run(id, question, JSON.stringify(options), now());
}
export function getPollMeta(id: number): { question: string; options: string[] } | undefined {
  const r = _getPollMeta.get(id) as any;
  return r ? { question: r.question, options: JSON.parse(r.options_json) } : undefined;
}

// ---- tap entries / votes -----------------------------------------------------------------------
const _insertTapEntry = db.prepare(
  "INSERT OR IGNORE INTO tap_entries (giveaway_id, nullifier, address, created_at) VALUES (?, ?, ?, ?)"
);
// Arrival order matters: FirstN giveaways reward the earliest taps, so commit in the order people
// tapped (without ORDER BY, SQLite walks the (giveaway_id, nullifier) key, i.e. nullifier order).
const _pendingEntries = db.prepare(
  "SELECT * FROM tap_entries WHERE giveaway_id = ? AND status = 'pending' ORDER BY created_at, rowid"
);
const _markEntriesCommitted = db.prepare(
  "UPDATE tap_entries SET status = 'committed', tx = ? WHERE giveaway_id = ? AND status = 'pending'"
);
const _markEntryCommitted = db.prepare(
  "UPDATE tap_entries SET status = 'committed', tx = ? WHERE giveaway_id = ? AND nullifier = ? AND status = 'pending'"
);
const _entryExists = db.prepare("SELECT 1 FROM tap_entries WHERE giveaway_id = ? AND nullifier = ?");
const _enteredGiveaways = db.prepare("SELECT giveaway_id AS id FROM tap_entries WHERE nullifier = ?");

export function addTapEntry(giveawayId: number, nullifier: string, address: string): boolean {
  if (_entryExists.get(giveawayId, nullifier)) return false; // already entered (one per person)
  _insertTapEntry.run(giveawayId, nullifier, address, now());
  return true;
}
/** The giveaway ids this human (nullifier) has entered - the authoritative participation record. */
export function enteredGiveawaysFor(nullifier: string): number[] {
  return (_enteredGiveaways.all(nullifier) as { id: number }[]).map((r) => r.id);
}
export function pendingEntries(giveawayId: number): { nullifier: string; address: string }[] {
  return _pendingEntries.all(giveawayId) as any;
}
export function markEntriesCommitted(giveawayId: number, tx: string, nullifiers?: string[]) {
  // Mark only the rows that were actually sent; a tap that arrived while the commit tx was mining
  // stays pending for the next flush instead of being silently marked committed.
  if (!nullifiers) return void _markEntriesCommitted.run(tx, giveawayId);
  const mark = db.transaction((ns: string[]) => {
    for (const n of ns) _markEntryCommitted.run(tx, giveawayId, n);
  });
  mark(nullifiers);
}

const _giveawaysWithPending = db.prepare(
  "SELECT DISTINCT giveaway_id AS id FROM tap_entries WHERE status = 'pending'"
);
export function giveawaysWithPendingEntries(): number[] {
  return (_giveawaysWithPending.all() as { id: number }[]).map((r) => r.id);
}

const _insertTapVote = db.prepare(
  "INSERT OR IGNORE INTO tap_votes (poll_id, nullifier, address, option, created_at) VALUES (?, ?, ?, ?, ?)"
);
const _pendingVotes = db.prepare(
  "SELECT * FROM tap_votes WHERE poll_id = ? AND status = 'pending' ORDER BY created_at, rowid"
);
const _markVotesCommitted = db.prepare(
  "UPDATE tap_votes SET status = 'committed', tx = ? WHERE poll_id = ? AND status = 'pending'"
);
const _markVoteCommitted = db.prepare(
  "UPDATE tap_votes SET status = 'committed', tx = ? WHERE poll_id = ? AND nullifier = ? AND status = 'pending'"
);
const _voteExists = db.prepare("SELECT 1 FROM tap_votes WHERE poll_id = ? AND nullifier = ?");

export function addTapVote(pollId: number, nullifier: string, address: string, option: number): boolean {
  if (_voteExists.get(pollId, nullifier)) return false;
  _insertTapVote.run(pollId, nullifier, address, option, now());
  return true;
}
export function pendingVotes(pollId: number): { nullifier: string; address: string; option: number }[] {
  return _pendingVotes.all(pollId) as any;
}
export function markVotesCommitted(pollId: number, tx: string, nullifiers?: string[]) {
  if (!nullifiers) return void _markVotesCommitted.run(tx, pollId);
  const mark = db.transaction((ns: string[]) => {
    for (const n of ns) _markVoteCommitted.run(tx, pollId, n);
  });
  mark(nullifiers);
}

const _pollsWithPending = db.prepare("SELECT DISTINCT poll_id AS id FROM tap_votes WHERE status = 'pending'");
export function pollsWithPendingVotes(): number[] {
  return (_pollsWithPending.all() as { id: number }[]).map((r) => r.id);
}

export function entryOf(giveawayId: number, nullifier: string): boolean {
  return !!_entryExists.get(giveawayId, nullifier);
}
export function voteOf(pollId: number, nullifier: string): boolean {
  return !!_voteExists.get(pollId, nullifier);
}

const _countEntriesBy = db.prepare("SELECT COUNT(*) AS c FROM tap_entries WHERE nullifier = ?");
const _countVotesBy = db.prepare("SELECT COUNT(*) AS c FROM tap_votes WHERE nullifier = ?");
export function participationOf(nullifier: string): { entries: number; votes: number } {
  return {
    entries: (_countEntriesBy.get(nullifier) as { c: number }).c,
    votes: (_countVotesBy.get(nullifier) as { c: number }).c,
  };
}

// ---- accounts ----------------------------------------------------------------------------------
export interface AccountRow {
  nullifier: string;
  agent_address: string;
  agent_id: string;
  agent_key_enc: string;
  account_key: string; // SHA-256 of the bearer token
  account_key_enc: string;
  payout_address: string | null;
  created_at: number;
}

const _insertAccount = db.prepare(
  `INSERT OR IGNORE INTO accounts
     (nullifier, agent_address, agent_id, agent_key_enc, account_key, account_key_enc, payout_address, created_at)
   VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
);
const _accountByNullifier = db.prepare("SELECT * FROM accounts WHERE nullifier = ?");
const _accountByKeyHash = db.prepare("SELECT * FROM accounts WHERE account_key = ?");
const _accountByAgent = db.prepare("SELECT * FROM accounts WHERE lower(agent_address) = lower(?)");
const _setPayout = db.prepare("UPDATE accounts SET payout_address = ? WHERE nullifier = ?");
const _countAccounts = db.prepare("SELECT COUNT(*) AS c FROM accounts");

/** Insert an account; returns false (and changes nothing) if this human already has one. */
export function insertAccount(row: Omit<AccountRow, "payout_address" | "created_at">): boolean {
  const r = _insertAccount.run(
    row.nullifier,
    row.agent_address,
    row.agent_id,
    row.agent_key_enc,
    row.account_key,
    row.account_key_enc,
    now()
  );
  return r.changes > 0;
}
export function accountByNullifier(nullifier: string): AccountRow | undefined {
  return _accountByNullifier.get(nullifier) as AccountRow | undefined;
}
export function accountByKeyHash(hash: string): AccountRow | undefined {
  return _accountByKeyHash.get(hash) as AccountRow | undefined;
}
export function accountByAgentAddress(address: string): AccountRow | undefined {
  return _accountByAgent.get(address) as AccountRow | undefined;
}
export function setPayoutAddress(nullifier: string, payout: string | null) {
  _setPayout.run(payout, nullifier);
}
export function accountCount(): number {
  return (_countAccounts.get() as { c: number }).c;
}

// ---- telegram links ----------------------------------------------------------------------------
const _upsertTgLink = db.prepare("INSERT OR REPLACE INTO tg_links (tg_id, nullifier, created_at) VALUES (?, ?, ?)");
const _tgLink = db.prepare("SELECT nullifier FROM tg_links WHERE tg_id = ?");
const _tgIdsFor = db.prepare("SELECT tg_id FROM tg_links WHERE nullifier = ?");

export function linkTelegram(tgId: string, nullifier: string) {
  _upsertTgLink.run(tgId, nullifier, now());
}
export function nullifierForTelegram(tgId: string): string | undefined {
  return (_tgLink.get(tgId) as { nullifier: string } | undefined)?.nullifier;
}
export function telegramIdsFor(nullifier: string): string[] {
  return (_tgIdsFor.all(nullifier) as { tg_id: string }[]).map((r) => r.tg_id);
}

// ---- pending host-funded giveaways + chat links ------------------------------------------------
export interface PendingGiveaway {
  id: number;
  chat_id: string;
  host_tg: string;
  nullifier: string;
  token: string;
  prize: string;
  winners: number;
  rule: number;
  draw_block: string;
  title: string;
  visibility: Visibility;
  matched_id: number | null;
  created_at: number;
}

const _insertPendingGiveaway = db.prepare(
  `INSERT INTO pending_giveaways (chat_id, host_tg, nullifier, token, prize, winners, rule, draw_block, title, visibility, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);
const _findPendingGiveaway = db.prepare(
  `SELECT * FROM pending_giveaways
    WHERE matched_id IS NULL AND lower(token) = lower(?) AND prize = ? AND winners = ? AND rule = ? AND draw_block = ?
    ORDER BY id DESC LIMIT 1`
);
const _matchPendingGiveaway = db.prepare("UPDATE pending_giveaways SET matched_id = ? WHERE id = ?");

export function insertPendingGiveaway(p: Omit<PendingGiveaway, "id" | "matched_id" | "created_at">): number {
  const r = _insertPendingGiveaway.run(
    p.chat_id, p.host_tg, p.nullifier, p.token, p.prize, p.winners, p.rule, p.draw_block, p.title, p.visibility ?? "public", now()
  );
  return Number(r.lastInsertRowid);
}
/** Match an on-chain GiveawayCreated to the pending Telegram request with the same parameters. */
export function matchPendingGiveaway(ev: {
  id: number; token: string; prize: string; winners: number; rule: number; drawBlock: string;
}): PendingGiveaway | undefined {
  const p = _findPendingGiveaway.get(ev.token, ev.prize, ev.winners, ev.rule, ev.drawBlock) as PendingGiveaway | undefined;
  if (!p) return undefined;
  _matchPendingGiveaway.run(ev.id, p.id);
  return { ...p, matched_id: ev.id };
}

const _setChat = db.prepare("INSERT OR REPLACE INTO chat_links (kind, item_id, chat_id) VALUES (?, ?, ?)");
const _getChat = db.prepare("SELECT chat_id FROM chat_links WHERE kind = ? AND item_id = ?");
export function setChatFor(kind: "giveaway" | "poll", id: number, chatId: string) {
  _setChat.run(kind, id, chatId);
}
export function chatFor(kind: "giveaway" | "poll", id: number): string | undefined {
  return (_getChat.get(kind, id) as { chat_id: string } | undefined)?.chat_id;
}

// ---- winnings ----------------------------------------------------------------------------------
export interface WinningRow {
  giveaway_id: number;
  nullifier: string;
  token: string;
  amount: string;
  status: "held" | "swept";
  tx: string | null;
  notified: number;
  created_at: number;
}

const _insertWinning = db.prepare(
  "INSERT OR IGNORE INTO winnings (giveaway_id, nullifier, token, amount, created_at) VALUES (?, ?, ?, ?, ?)"
);
const _heldWinnings = db.prepare("SELECT * FROM winnings WHERE status = 'held' ORDER BY created_at");
const _heldWinningsFor = db.prepare("SELECT * FROM winnings WHERE status = 'held' AND nullifier = ?");
const _winningsFor = db.prepare("SELECT * FROM winnings WHERE nullifier = ? ORDER BY created_at DESC");
const _markSwept = db.prepare(
  "UPDATE winnings SET status = 'swept', tx = ? WHERE nullifier = ? AND lower(token) = lower(?) AND status = 'held'"
);
const _markNotified = db.prepare("UPDATE winnings SET notified = 1 WHERE giveaway_id = ? AND nullifier = ?");

export function recordWinning(giveawayId: number, nullifier: string, token: string, amount: string): boolean {
  return _insertWinning.run(giveawayId, nullifier, token, amount, now()).changes > 0;
}
export function heldWinnings(nullifier?: string): WinningRow[] {
  return (nullifier ? _heldWinningsFor.all(nullifier) : _heldWinnings.all()) as WinningRow[];
}
export function winningsFor(nullifier: string): WinningRow[] {
  return _winningsFor.all(nullifier) as WinningRow[];
}
export function markWinningsSwept(nullifier: string, token: string, tx: string) {
  _markSwept.run(tx, nullifier, token);
}
export function markWinningNotified(giveawayId: number, nullifier: string) {
  _markNotified.run(giveawayId, nullifier);
}

// ---- decisions (the public "proof it works" record) --------------------------------------------
export type Outcome = "served" | "turned_away" | "payment_required" | "refused";

export interface DecisionInput {
  action: "join" | "enter" | "vote";
  itemId?: number | null;
  outcome: Outcome;
  status: number;
  channel: "agent" | "web";
  nullifier?: string | null;
  address?: string | null;
  agentId?: string | null;
  tx?: string | null;
  reason?: string | null;
}

export interface DecisionRow {
  id: number;
  action: string;
  item_id: number | null;
  outcome: Outcome;
  status: number;
  channel: string;
  nullifier: string | null;
  address: string | null;
  agent_id: string | null;
  tx: string | null;
  reason: string | null;
  created_at: number;
}

const _insertDecision = db.prepare(
  `INSERT INTO decisions (action, item_id, outcome, status, channel, nullifier, address, agent_id, tx, reason, created_at)
   VALUES (@action, @item_id, @outcome, @status, @channel, @nullifier, @address, @agent_id, @tx, @reason, @created_at)`
);
const _recentDecisions = db.prepare("SELECT * FROM decisions ORDER BY created_at DESC, id DESC LIMIT ?");
const _decisionsForGiveaway = db.prepare(
  "SELECT * FROM decisions WHERE action = 'enter' AND item_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
);
const _decisionCounts = db.prepare("SELECT outcome, COUNT(*) AS c FROM decisions GROUP BY outcome");
const _humansServed = db.prepare(
  "SELECT COUNT(DISTINCT nullifier) AS c FROM decisions WHERE outcome = 'served' AND nullifier IS NOT NULL"
);

export function recordDecision(d: DecisionInput): void {
  _insertDecision.run({
    action: d.action,
    item_id: d.itemId ?? null,
    outcome: d.outcome,
    status: d.status,
    channel: d.channel,
    nullifier: d.nullifier ?? null,
    address: d.address ?? null,
    agent_id: d.agentId ?? null,
    tx: d.tx ?? null,
    reason: d.reason ?? null,
    created_at: now(),
  });
}
export function recentDecisions(limit = 30): DecisionRow[] {
  return _recentDecisions.all(limit) as DecisionRow[];
}
export function decisionsForGiveaway(id: number, limit = 50): DecisionRow[] {
  return _decisionsForGiveaway.all(id, limit) as DecisionRow[];
}
export interface DecisionCounts {
  served: number;
  turnedAway: number;
  paymentRequired: number;
  refused: number;
  total: number;
  humansServed: number;
}
const _identities = db.prepare(
  "SELECT DISTINCT nullifier, LOWER(address) AS address FROM decisions WHERE nullifier IS NOT NULL AND address IS NOT NULL"
);
const _servedHumans = db.prepare(
  "SELECT nullifier, SUM(CASE WHEN tx IS NOT NULL THEN 1 ELSE 0 END) AS paid FROM decisions WHERE outcome = 'served' AND nullifier IS NOT NULL GROUP BY nullifier"
);

export interface TeamSplit {
  /** Nullifiers of humans seen acting through a team wallet. */
  teamNullifiers: Set<string>;
  humans: { team: number; independent: number };
  x402Payments: { team: number; independent: number };
}

/**
 * Split served humans and x402 payments into TEAM and INDEPENDENT. A human is team if any of their agents
 * ever acted through a team wallet, so a teammate's second agent is still counted as team.
 */
export function teamSplit(teamAddresses: string[]): TeamSplit {
  const team = new Set(teamAddresses.map((a) => a.toLowerCase()));
  const teamNullifiers = new Set<string>();
  for (const r of _identities.all() as { nullifier: string; address: string }[]) {
    if (team.has(r.address)) teamNullifiers.add(r.nullifier);
  }
  const out: TeamSplit = { teamNullifiers, humans: { team: 0, independent: 0 }, x402Payments: { team: 0, independent: 0 } };
  for (const r of _servedHumans.all() as { nullifier: string; paid: number }[]) {
    const k = teamNullifiers.has(r.nullifier) ? "team" : "independent";
    out.humans[k]++;
    out.x402Payments[k] += r.paid;
  }
  return out;
}

export function decisionCounts(): DecisionCounts {
  const rows = _decisionCounts.all() as { outcome: Outcome; c: number }[];
  const by = Object.fromEntries(rows.map((r) => [r.outcome, r.c])) as Record<Outcome, number>;
  const served = by.served ?? 0;
  const turnedAway = by.turned_away ?? 0;
  const paymentRequired = by.payment_required ?? 0;
  const refused = by.refused ?? 0;
  return {
    served,
    turnedAway,
    paymentRequired,
    refused,
    total: served + turnedAway + paymentRequired + refused,
    humansServed: (_humansServed.get() as { c: number }).c,
  };
}

// ---- kv (watcher cursor etc.) ------------------------------------------------------------------
const _kvGet = db.prepare("SELECT v FROM kv WHERE k = ?");
const _kvSet = db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)");
export function kvGet(k: string): string | undefined {
  return (_kvGet.get(k) as { v: string } | undefined)?.v;
}
export function kvSet(k: string, v: string) {
  _kvSet.run(k, v);
}

export default db;
