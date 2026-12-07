const BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") || "";
/** The OneSeat API base URL (empty = same origin). Exported so the judge console can probe raw responses. */
export const API_BASE = BASE;

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json() as Promise<T>;
}

export interface ApiConfig {
  network: string;
  chainId: number;
  registry: string;
  giveaway: string | null;
  poll: string | null;
  joinPrice: string;
  entryPrice?: string;
  usdc: { address: string; name: string; version: string; decimals: number };
  /** All stablecoins known on this network, by symbol. Used to label/format a prize in any token. */
  stables?: Record<string, { address: string; name: string; version: string; decimals: number }>;
  /** Every token a giveaway prize can be funded in (dollar stables + Celo locals), by symbol. */
  tokens?: Record<string, { address: string; decimals: number }>;
  publicUrl: string;
  accounts?: boolean;
}

export interface GiveawayView {
  id: number;
  host: string;
  token: string;
  prize: string;
  winnerCount: number;
  rule: number;
  entryMode: number;
  drawBlock: string;
  state: number;
  entrantCount: number;
  title?: string;
  description?: string;
  visibility?: "public" | "private";
  /** The resolved draw, recorded by the backend watcher, so the web verifies without scanning logs. */
  resolved?: { seed: string; winners: string[]; perWinner: string; tx: string | null } | null;
}

export interface PollView {
  id: number;
  host: string;
  numOptions: number;
  closeBlock: string;
  mode: number;
  closed: boolean;
  totalVotes: number;
  tally: number[];
  question?: string;
  options?: string[];
}

export type Outcome = "served" | "turned_away" | "payment_required" | "refused";

export interface ProofDecision {
  action: string;
  itemId: number | null;
  outcome: Outcome;
  status: number;
  channel: "agent" | "web";
  subject: string;
  /** True when this human has acted through a team wallet (the team's own activity). */
  team?: boolean;
  tx: string | null;
  reason: string | null;
  at: number;
}

export interface ProofData {
  network: string;
  split?: {
    humans: { team: number; independent: number };
    x402Payments: { team: number; independent: number };
  };
  totals: {
    humansServed: number;
    seats: number;
    served: number;
    turnedAway: number;
    paymentRequired: number;
    refused: number;
    total: number;
  };
  recent: ProofDecision[];
}

export interface GiveawayProof {
  id: number;
  title: string;
  state: number;
  entrantCount: number;
  resolved: { seed: string; winners: string[]; perWinner: string; tx: string | null } | null;
  tally: { served: number; turnedAway: number; paymentRequired: number; refused: number };
  recent: ProofDecision[];
}

export const api = {
  config: () => get<ApiConfig>("/api/config"),
  stats: () => get<{ seats: number; accounts?: number; network: string }>("/api/stats"),
  proof: () => get<ProofData>("/api/proof"),
  giveawayProof: (id: number) => get<GiveawayProof>(`/api/giveaways/${id}/proof`),
  giveaway: (id: number) => get<GiveawayView>(`/api/giveaways/${id}`),
  poll: (id: number) => get<PollView>(`/api/polls/${id}`),

  // ---- OneSeat Accounts ----
  registerStart: () => post<{ sessionId: string; scanUrl: string; deepLink: string }>("/api/account/register/start", {}),
  registerStatus: (sessionId: string) =>
    get<RegisterStatus>(`/api/account/register/status?sessionId=${encodeURIComponent(sessionId)}`),
  login: (accountKey: string) => post<{ ok: true; account: AccountProfile }>("/api/account/login", {}, accountKey),
  setPayout: (accountKey: string, payoutAddress: string | null) =>
    post<{ ok: true; account: AccountProfile }>("/api/account/payout", { payoutAddress }, accountKey),
  /** One-tap Telegram linking: a short-lived, single-use t.me link (the account key is never in it). */
  telegramLink: (accountKey: string) =>
    post<{ ok: true; url: string; expiresAt: number }>("/api/account/telegram-link", {}, accountKey),
  sweep: (accountKey: string) => post<{ ok: boolean; status: string; swept?: { token: string; amount: string; tx: string }[] }>("/api/account/sweep", {}, accountKey),
  enter: (accountKey: string, id: number, joinToken?: string) =>
    post<{ ok: boolean; reason?: string }>(`/api/giveaways/${id}/enter`, {}, accountKey, true, joinToken ? { "x-oneseat-join-token": joinToken } : undefined),
  vote: (accountKey: string, id: number, option: number) =>
    post<{ ok: boolean; reason?: string }>(`/api/polls/${id}/vote`, { option }, accountKey, true),
  // The on-chain host registers a giveaway's title + visibility (signed by their wallet). Private returns a token.
  setGiveawayMeta: (id: number, body: { visibility: "public" | "private"; title?: string; description?: string; address: string; signature: string }) =>
    post<{ ok: boolean; reason?: string; visibility?: string; joinToken?: string }>(`/api/giveaways/${id}/meta`, body, undefined, true),
  setPollMeta: (id: number, body: { question: string; options: string[]; address: string; signature: string }) =>
    post<{ ok: boolean; reason?: string }>(`/api/polls/${id}/meta`, body, undefined, true),
};

export type RegisterStatus =
  | { status: "pending" }
  | { status: "ready"; accountKey: string; agentAddress: string; agentId: string; existing: boolean }
  | { status: "expired" | "failed" | "unknown"; reason?: string };

export interface AccountProfile {
  agentAddress: string;
  agentId: string;
  payoutAddress: string | null;
  createdAt: number;
  hasSeat: boolean;
  enteredGiveaways?: number[];
  telegramLinked: boolean;
  stats: {
    entries: number;
    votes: number;
    wins: number;
    heldWinnings: { giveawayId: number; token: string; amount: string }[];
  };
}

/** POST JSON. The account key rides in a header, never in the URL. `allowError` returns 4xx bodies. */
async function post<T>(path: string, body: unknown, accountKey?: string, allowError = false, extraHeaders?: Record<string, string>): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(accountKey ? { "x-oneseat-account-key": accountKey } : {}),
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && !(allowError && res.status === 400)) {
    throw new Error((json as { reason?: string }).reason || `${path} -> ${res.status}`);
  }
  return json as T;
}

// ---- current session (the account key lives in this browser's localStorage) ----
const SESSION_KEY = "oneseat.accountKey";
export const session = {
  get: (): string | null => {
    try {
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  },
  set: (k: string) => localStorage.setItem(SESSION_KEY, k),
  clear: () => localStorage.removeItem(SESSION_KEY),
};
