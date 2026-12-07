import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../src/api.js";
import * as accounts from "../src/accounts.js";
import { RegistrationManager } from "../src/registration.js";
import type { SweepChain } from "../src/sweep.js";

const PK = "0x" + "12".repeat(32);
let server: Server;
let base = "";
let accountKey = "";
const transfers: { to: string; amount: bigint }[] = [];

const sweepChain: SweepChain = {
  tokenBalance: async () => 42n,
  prepareGas: async () => 0n,
  transferToken: async (_pk, _t, to, amount) => {
    transfers.push({ to, amount });
    return ("0x" + "ab".repeat(32)) as `0x${string}`;
  },
  waitForTx: async () => undefined,
};

beforeAll(async () => {
  accountKey = accounts.createAccount({
    nullifier: "777",
    agentAddress: "0xB000000000000000000000000000000000000001",
    agentId: "3",
    agentPrivateKey: PK,
  }).accountKey;
  const registration = new RegistrationManager({
    start: async () => ({
      scanUrl: "https://example.test/qr.png",
      deepLink: "https://example.test/link",
      agentAddress: "0xB000000000000000000000000000000000000002",
      waitForCompletion: () => new Promise(() => undefined),
      exportKey: async () => PK,
    }),
    resolveHuman: async () => ({ agentId: 1n, nullifier: 1n }),
    createAccount: accounts.createAccount,
  });
  server = createApp({ registration, sweepChain }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json()) as any };
}

describe("account HTTP API", () => {
  it("starts a registration and reports it pending", async () => {
    const s = await post("/api/account/register/start", {});
    expect(s.status).toBe(200);
    expect(s.json.scanUrl).toBe("https://example.test/qr.png");
    const st = await fetch(`${base}/api/account/register/status?sessionId=${s.json.sessionId}`);
    expect(await st.json()).toEqual({ status: "pending" });
    expect((await fetch(`${base}/api/account/register/status?sessionId=nope`)).status).toBe(404);
  });

  it("logs in with the account key and never returns secrets", async () => {
    const r = await post("/api/account/login", { accountKey });
    expect(r.status).toBe(200);
    expect(r.json.account.agentAddress.toLowerCase()).toBe("0xb000000000000000000000000000000000000001");
    const raw = JSON.stringify(r.json);
    expect(raw).not.toContain(PK.slice(2));
    expect(raw).not.toContain(accountKey);
    expect(raw).not.toMatch(/agent_key|account_key|v1:/);
    expect((await post("/api/account/login", { accountKey: accounts.newAccountKey() })).status).toBe(401);
  });

  it("sets the payout address and sweeps only there", async () => {
    expect((await post("/api/account/sweep", {}, { "x-oneseat-account-key": accountKey })).json.reason).toBe("no_payout_address");
    const bad = await post("/api/account/payout", { accountKey, payoutAddress: "0x123" });
    expect(bad.status).toBe(400);
    const ok = await post("/api/account/payout", { accountKey, payoutAddress: "0xC000000000000000000000000000000000000001" });
    expect(ok.json.account.payoutAddress).toBe("0xC000000000000000000000000000000000000001");
    const s = await post("/api/account/sweep", {}, { "x-oneseat-account-key": accountKey });
    expect(s.json.ok).toBe(true);
    expect(transfers).toEqual([{ to: "0xC000000000000000000000000000000000000001", amount: 42n }]);
  });

  it("routes enter/vote by account key, and keeps the Self-signed path for everything else", async () => {
    // Use ids that do not exist on-chain, so "reaches the service" lands on a clean 400 (not_open)
    // regardless of any seeded live giveaway/poll. (These assertions check routing, not the draw.)
    const ABSENT = 90000001;
    // Bad account key: rejected by the account route.
    expect((await post(`/api/giveaways/${ABSENT}/enter`, { accountKey: accounts.newAccountKey() })).status).toBe(401);
    // Valid key: reaches the service and gets a clean 400 for a non-existent giveaway.
    const ok = await post(`/api/giveaways/${ABSENT}/enter`, {}, { "x-oneseat-account-key": accountKey });
    expect(ok.status).toBe(400);
    expect(ok.json.ok).toBe(false);
    const v = await post(`/api/polls/${ABSENT}/vote`, { accountKey, option: 0 });
    expect(v.status).toBe(400);
    // No key, no Self signature: the original agent route answers (401 from the Self gate).
    expect((await post(`/api/giveaways/${ABSENT}/enter`, {})).status).toBe(401);
  });
});

describe("one-tap Telegram linking", () => {
  it("issues a single-use t.me link code to an authenticated account, never the key", async () => {
    const r = await post("/api/account/telegram-link", {}, { "x-oneseat-account-key": accountKey });
    expect(r.status).toBe(200);
    expect(r.json.url).toMatch(/^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=link_[A-Za-z0-9_-]{24}$/);
    expect(r.json.url).not.toContain(accountKey);
    const code = String(r.json.url).split("link_")[1]!;
    const linked = accounts.linkTelegramWithCode(424242, code);
    expect(linked?.nullifier).toBe("777");
    expect(accounts.accountForTelegram(424242)?.nullifier).toBe("777");
    expect(accounts.linkTelegramWithCode(515151, code)).toBeUndefined(); // single use
  });

  it("refuses without an account key", async () => {
    expect((await post("/api/account/telegram-link", {})).status).toBe(401);
  });

  it("expires codes after ten minutes and ignores unknown codes", () => {
    const { code } = accounts.createTelegramLinkCode("777", 1_000);
    expect(accounts.linkTelegramWithCode(616161, code, 1_000 + accounts.TELEGRAM_LINK_TTL_MS)).toBeUndefined();
    expect(accounts.linkTelegramWithCode(616161, "not-a-real-code")).toBeUndefined();
  });
});
