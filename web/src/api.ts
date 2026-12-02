const BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") || "";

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
  usdc: { address: string; name: string; version: string; decimals: number };
  publicUrl: string;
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

export const api = {
  config: () => get<ApiConfig>("/api/config"),
  stats: () => get<{ seats: number; network: string }>("/api/stats"),
  giveaway: (id: number) => get<GiveawayView>(`/api/giveaways/${id}`),
  poll: (id: number) => get<PollView>(`/api/polls/${id}`),
};
