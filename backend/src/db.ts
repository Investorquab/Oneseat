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
`);

const now = () => Date.now();

// ---- seats -------------------------------------------------------------------------------------
const _insertSeat = db.prepare(
  "INSERT OR IGNORE INTO seats (nullifier, address, agent_id, join_tx, created_at) VALUES (?, ?, ?, ?, ?)"
);
const _getSeat = db.prepare("SELECT * FROM seats WHERE nullifier = ?");
const _countSeats = db.prepare("SELECT COUNT(*) AS c FROM seats");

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
export function hasSeat(nullifier: string): boolean {
  return !!getSeat(nullifier);
}
export function seatCount(): number {
  return (_countSeats.get() as { c: number }).c;
}

// ---- meta --------------------------------------------------------------------------------------
const _upsertGiveawayMeta = db.prepare(
  "INSERT OR REPLACE INTO giveaway_meta (id, title, description, created_at) VALUES (?, ?, ?, ?)"
);
const _getGiveawayMeta = db.prepare("SELECT * FROM giveaway_meta WHERE id = ?");
const _upsertPollMeta = db.prepare(
  "INSERT OR REPLACE INTO poll_meta (id, question, options_json, created_at) VALUES (?, ?, ?, ?)"
);
const _getPollMeta = db.prepare("SELECT * FROM poll_meta WHERE id = ?");

export function setGiveawayMeta(id: number, title: string, description: string) {
  _upsertGiveawayMeta.run(id, title, description, now());
}
export function getGiveawayMeta(id: number): { title: string; description: string } | undefined {
  const r = _getGiveawayMeta.get(id) as any;
  return r ? { title: r.title, description: r.description } : undefined;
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
const _pendingEntries = db.prepare("SELECT * FROM tap_entries WHERE giveaway_id = ? AND status = 'pending'");
const _markEntriesCommitted = db.prepare(
  "UPDATE tap_entries SET status = 'committed', tx = ? WHERE giveaway_id = ? AND status = 'pending'"
);
const _entryExists = db.prepare("SELECT 1 FROM tap_entries WHERE giveaway_id = ? AND nullifier = ?");

export function addTapEntry(giveawayId: number, nullifier: string, address: string): boolean {
  if (_entryExists.get(giveawayId, nullifier)) return false; // already entered (one per person)
  _insertTapEntry.run(giveawayId, nullifier, address, now());
  return true;
}
export function pendingEntries(giveawayId: number): { nullifier: string; address: string }[] {
  return _pendingEntries.all(giveawayId) as any;
}
export function markEntriesCommitted(giveawayId: number, tx: string) {
  _markEntriesCommitted.run(tx, giveawayId);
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
const _pendingVotes = db.prepare("SELECT * FROM tap_votes WHERE poll_id = ? AND status = 'pending'");
const _markVotesCommitted = db.prepare(
  "UPDATE tap_votes SET status = 'committed', tx = ? WHERE poll_id = ? AND status = 'pending'"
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
export function markVotesCommitted(pollId: number, tx: string) {
  _markVotesCommitted.run(tx, pollId);
}

const _pollsWithPending = db.prepare("SELECT DISTINCT poll_id AS id FROM tap_votes WHERE status = 'pending'");
export function pollsWithPendingVotes(): number[] {
  return (_pollsWithPending.all() as { id: number }[]).map((r) => r.id);
}

export default db;
