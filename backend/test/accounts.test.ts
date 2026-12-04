import { describe, it, expect } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import * as accounts from "../src/accounts.js";
import * as db from "../src/db.js";

const AGENT_A = "0x1111111111111111111111111111111111111111";
const AGENT_B = "0x2222222222222222222222222222222222222222";
const PK = "0x" + "ab".repeat(32);

describe("encryption at rest", () => {
  it("round-trips with AES-256-GCM and uses a fresh IV each time", () => {
    const a = accounts.encrypt("secret");
    const b = accounts.encrypt("secret");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
    expect(a).not.toContain("secret");
    expect(accounts.decrypt(a)).toBe("secret");
  });

  it("rejects tampered ciphertext", () => {
    const a = accounts.encrypt("secret");
    const buf = Buffer.from(a.slice(3), "base64url");
    buf[buf.length - 1] ^= 0xff;
    expect(() => accounts.decrypt("v1:" + buf.toString("base64url"))).toThrow();
  });

  it("accepts hex and base64 32-byte keys only", () => {
    expect(accounts.parseEncKey("0x" + "00".repeat(32)).length).toBe(32);
    expect(accounts.parseEncKey(Buffer.alloc(32, 7).toString("base64")).length).toBe(32);
    expect(() => accounts.parseEncKey("abcd")).toThrow();
  });
});

describe("accounts", () => {
  it("creates one account per human and dedups by nullifier", () => {
    const first = accounts.createAccount({ nullifier: "900", agentAddress: AGENT_A, agentId: "5", agentPrivateKey: PK });
    expect(first.created).toBe(true);
    expect(accounts.looksLikeAccountKey(first.accountKey)).toBe(true);

    // Same person registers a second agent: no second account, same key returned (recovery).
    const again = accounts.createAccount({ nullifier: "900", agentAddress: AGENT_B, agentId: "6", agentPrivateKey: PK });
    expect(again.created).toBe(false);
    expect(again.accountKey).toBe(first.accountKey);
    expect(again.account.agentAddress).toBe(AGENT_A);
  });

  it("stores neither the agent key nor the account key in clear", () => {
    const { accountKey } = accounts.createAccount({ nullifier: "901", agentAddress: AGENT_B, agentId: "7", agentPrivateKey: PK });
    const row = db.accountByNullifier("901")!;
    const raw = JSON.stringify(row);
    expect(raw).not.toContain(PK.slice(2));
    expect(raw).not.toContain(accountKey);
    expect(row.account_key).toBe(accounts.hashAccountKey(accountKey));
  });

  it("logs in by account key and rejects unknown or malformed keys", () => {
    const { accountKey } = accounts.createAccount({ nullifier: "902", agentAddress: "0x3333333333333333333333333333333333333333", agentId: "8", agentPrivateKey: PK });
    expect(accounts.getAccountByKey(accountKey)?.nullifier).toBe("902");
    expect(accounts.getAccountByKey(accounts.newAccountKey())).toBeUndefined();
    expect(accounts.getAccountByKey("nope")).toBeUndefined();
  });

  it("decrypts the agent key only inside withAgentKey", async () => {
    accounts.createAccount({ nullifier: "903", agentAddress: "0x4444444444444444444444444444444444444444", agentId: "9", agentPrivateKey: PK });
    const seen = await accounts.withAgentKey("903", async (pk) => pk);
    expect(seen).toBe(PK);
  });

  it("validates the payout address", () => {
    accounts.createAccount({ nullifier: "904", agentAddress: "0x5555555555555555555555555555555555555555", agentId: "10", agentPrivateKey: PK });
    expect(() => accounts.setPayout("904", "not-an-address")).toThrow();
    expect(() => accounts.setPayout("904", "0x0000000000000000000000000000000000000000")).toThrow();
    expect(() => accounts.setPayout("904", "0x5555555555555555555555555555555555555555")).toThrow();
    const a = accounts.setPayout("904", "0x6666666666666666666666666666666666666666");
    expect(a.payoutAddress).toBe("0x6666666666666666666666666666666666666666");
  });

  it("public profile never exposes secrets", () => {
    const { account } = accounts.createAccount({ nullifier: "905", agentAddress: "0x7777777777777777777777777777777777777777", agentId: "11", agentPrivateKey: PK });
    const p = JSON.stringify(accounts.publicProfile(account));
    expect(p).not.toMatch(/agent_key|account_key|v1:/);
    expect(p).not.toContain(PK.slice(2));
  });
});

describe("account key auth middleware", () => {
  async function call(headers: Record<string, string>, body?: unknown) {
    const app = express();
    app.use(express.json());
    app.post("/x", accounts.requireAccount(), (req, res) => res.json({ n: accounts.accountOf(req).nullifier }));
    const server = app.listen(0);
    const port = (server.address() as AddressInfo).port;
    try {
      const r = await fetch(`http://127.0.0.1:${port}/x`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body ?? {}),
      });
      return { status: r.status, json: (await r.json()) as any };
    } finally {
      server.close();
    }
  }

  it("accepts the header or the JSON field and rejects bad keys", async () => {
    const { accountKey } = accounts.createAccount({ nullifier: "906", agentAddress: "0x8888888888888888888888888888888888888888", agentId: "12", agentPrivateKey: PK });
    expect((await call({ [accounts.ACCOUNT_KEY_HEADER]: accountKey })).json.n).toBe("906");
    expect((await call({}, { accountKey })).json.n).toBe("906");
    expect((await call({ [accounts.ACCOUNT_KEY_HEADER]: accounts.newAccountKey() })).status).toBe(401);
    expect((await call({})).status).toBe(401);
  });
});
