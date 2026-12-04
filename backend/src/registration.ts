import { randomBytes } from "node:crypto";
import { requestRegistration, ExpiredSessionError, type RegistrationSession } from "@selfxyz/agent-sdk";
import { config } from "./config.js";
import * as accounts from "./accounts.js";
import { agentHuman } from "./chain.js";

/**
 * In-browser Self registration.
 *
 * The server starts a wallet-free Self Agent ID registration, the browser shows the QR (scanUrl) or the
 * deep link, and the person scans their passport once in the Self app. When the session completes the
 * server immediately exports the agent key (the SDK allows that for 30 minutes after completion, so we
 * never rely on the browser coming back in time), reads the human nullifier from the registry, and
 * creates (or returns) the OneSeat account. Sessions live in memory only.
 */

/** Registration completes within the SDK's default 30 minute window. */
export const REGISTRATION_TIMEOUT_MS = 30 * 60_000;
/** Keep finished sessions around a little longer so a reloaded page can still collect the result. */
const SESSION_TTL_MS = 45 * 60_000;
const MAX_SESSIONS = 500;
const MAX_STARTS_PER_CLIENT = 5;
const START_WINDOW_MS = 10 * 60_000;

export type SessionLike = Pick<RegistrationSession, "scanUrl" | "deepLink" | "agentAddress" | "waitForCompletion" | "exportKey">;

export interface RegistrationDeps {
  start(): Promise<SessionLike>;
  resolveHuman(agentAddress: string): Promise<{ agentId: bigint; nullifier: bigint }>;
  createAccount: typeof accounts.createAccount;
  /** Delay between nullifier lookups while the registry catches up. */
  retryDelayMs?: number;
  retries?: number;
}

export type RegistrationStatus =
  | { status: "pending" }
  | { status: "ready"; accountKey: string; agentAddress: string; agentId: string; existing: boolean }
  | { status: "expired"; reason: string }
  | { status: "failed"; reason: string };

interface Entry {
  createdAt: number;
  client: string;
  state: RegistrationStatus;
}

export class RegistrationManager {
  private sessions = new Map<string, Entry>();

  constructor(private deps: RegistrationDeps) {}

  /** Start a registration. Throws "rate_limited" / "busy" when limits are hit. */
  async start(client = "anon"): Promise<{ sessionId: string; scanUrl: string; deepLink: string; agentAddress: string }> {
    this.prune();
    const recent = [...this.sessions.values()].filter(
      (e) => e.client === client && Date.now() - e.createdAt < START_WINDOW_MS
    ).length;
    if (recent >= MAX_STARTS_PER_CLIENT) throw new Error("rate_limited");
    if (this.sessions.size >= MAX_SESSIONS) throw new Error("busy");

    const session = await this.deps.start();
    const sessionId = randomBytes(18).toString("base64url");
    this.sessions.set(sessionId, { createdAt: Date.now(), client, state: { status: "pending" } });
    void this.run(sessionId, session);
    return { sessionId, scanUrl: session.scanUrl, deepLink: session.deepLink, agentAddress: session.agentAddress };
  }

  status(sessionId: string): RegistrationStatus | undefined {
    this.prune();
    return this.sessions.get(sessionId)?.state;
  }

  /** Resolves once the background task for a session has finished (for tests). */
  async settled(sessionId: string, timeoutMs = 5_000): Promise<RegistrationStatus | undefined> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const s = this.sessions.get(sessionId)?.state;
      if (s && s.status !== "pending") return s;
      await new Promise((r) => setTimeout(r, 5));
    }
    return this.sessions.get(sessionId)?.state;
  }

  private set(sessionId: string, state: RegistrationStatus) {
    const e = this.sessions.get(sessionId);
    if (e) e.state = state;
  }

  private async run(sessionId: string, session: SessionLike) {
    try {
      const done = await session.waitForCompletion({ timeoutMs: REGISTRATION_TIMEOUT_MS });
      // Export right away: the export endpoint only works for a limited time after completion.
      const privateKey = await session.exportKey();
      const agentAddress = done.agentAddress || session.agentAddress;
      const human = await this.resolveHuman(agentAddress);
      if (human.nullifier === 0n) {
        this.set(sessionId, { status: "failed", reason: "The agent is not verified on-chain yet. Try again in a minute." });
        return;
      }
      const agentId = human.agentId !== 0n ? human.agentId.toString() : String(done.agentId);
      const r = this.deps.createAccount({
        nullifier: human.nullifier.toString(),
        agentAddress,
        agentId,
        agentPrivateKey: privateKey,
      });
      this.set(sessionId, {
        status: "ready",
        accountKey: r.accountKey,
        agentAddress: r.account.agentAddress,
        agentId: r.account.agentId,
        existing: !r.created,
      });
    } catch (e) {
      if (e instanceof ExpiredSessionError || /did not complete within/i.test(String((e as Error)?.message))) {
        this.set(sessionId, { status: "expired", reason: "The registration session expired. Start again." });
      } else {
        // Keep the reason generic: SDK errors can echo request details.
        console.error("[register] session failed:", (e as Error)?.message ?? e);
        this.set(sessionId, { status: "failed", reason: "Registration failed. Start again." });
      }
    }
  }

  private async resolveHuman(agentAddress: string) {
    const retries = this.deps.retries ?? 10;
    const delay = this.deps.retryDelayMs ?? 3_000;
    let last = { agentId: 0n, nullifier: 0n };
    for (let i = 0; i <= retries; i++) {
      last = await this.deps.resolveHuman(agentAddress).catch(() => last);
      if (last.nullifier !== 0n) return last;
      if (i < retries) await new Promise((r) => setTimeout(r, delay));
    }
    return last;
  }

  private prune() {
    const now = Date.now();
    for (const [id, e] of this.sessions) if (now - e.createdAt > SESSION_TTL_MS) this.sessions.delete(id);
  }
}

/** Production wiring: real Self API + registry reads + the accounts table. */
export function createRegistrationManager(): RegistrationManager {
  return new RegistrationManager({
    start: () => requestRegistration({ mode: "wallet-free", network: config.isMainnet ? "mainnet" : "testnet" }),
    resolveHuman: agentHuman,
    createAccount: accounts.createAccount,
  });
}
