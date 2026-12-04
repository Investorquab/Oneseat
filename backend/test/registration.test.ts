import { describe, it, expect } from "vitest";
import { ExpiredSessionError } from "@selfxyz/agent-sdk";
import * as accounts from "../src/accounts.js";
import { RegistrationManager, type SessionLike } from "../src/registration.js";

const PK = "0x" + "ef".repeat(32);

function fakeSession(agentAddress: string, outcome: "ok" | "expired" | "fail" = "ok") {
  let resolve!: () => void;
  const gate = new Promise<void>((r) => (resolve = r));
  let exported = 0;
  const session: SessionLike = {
    scanUrl: "https://example.test/qr.png",
    deepLink: "https://example.test/deeplink",
    agentAddress,
    async waitForCompletion() {
      await gate;
      if (outcome === "expired") throw new ExpiredSessionError();
      if (outcome === "fail") throw new Error("boom");
      return { agentId: 77, agentAddress };
    },
    async exportKey() {
      exported++;
      return PK;
    },
  };
  return { session, complete: resolve, exported: () => exported };
}

function manager(session: SessionLike, nullifier: bigint) {
  return new RegistrationManager({
    start: async () => session,
    resolveHuman: async () => ({ agentId: 77n, nullifier }),
    createAccount: accounts.createAccount,
    retries: 1,
    retryDelayMs: 1,
  });
}

describe("in-browser registration", () => {
  it("is pending until the scan completes, then returns an account key", async () => {
    const f = fakeSession("0xA000000000000000000000000000000000000001");
    const m = manager(f.session, 1234n);
    const s = await m.start("ip1");
    expect(s.scanUrl).toBe("https://example.test/qr.png");
    expect(m.status(s.sessionId)).toEqual({ status: "pending" });

    f.complete();
    const done = await m.settled(s.sessionId);
    expect(done?.status).toBe("ready");
    if (done?.status !== "ready") throw new Error("not ready");
    expect(f.exported()).toBe(1); // exported once, right after completion
    expect(accounts.getAccountByKey(done.accountKey)?.nullifier).toBe("1234");
    expect(done.existing).toBe(false);
  });

  it("returns the existing account when the same human registers again", async () => {
    const f1 = fakeSession("0xA000000000000000000000000000000000000002");
    const m1 = manager(f1.session, 5555n);
    const s1 = await m1.start("ip2");
    f1.complete();
    const r1 = await m1.settled(s1.sessionId);

    const f2 = fakeSession("0xA000000000000000000000000000000000000003");
    const m2 = manager(f2.session, 5555n);
    const s2 = await m2.start("ip2");
    f2.complete();
    const r2 = await m2.settled(s2.sessionId);

    if (r1?.status !== "ready" || r2?.status !== "ready") throw new Error("not ready");
    expect(r2.existing).toBe(true);
    expect(r2.accountKey).toBe(r1.accountKey);
    expect(r2.agentAddress.toLowerCase()).toBe("0xa000000000000000000000000000000000000002");
  });

  it("reports expiry and failure cleanly", async () => {
    const e = fakeSession("0xA000000000000000000000000000000000000004", "expired");
    const me = manager(e.session, 1n);
    const se = await me.start("ip3");
    e.complete();
    expect((await me.settled(se.sessionId))?.status).toBe("expired");

    const f = fakeSession("0xA000000000000000000000000000000000000005", "fail");
    const mf = manager(f.session, 1n);
    const sf = await mf.start("ip3");
    f.complete();
    expect((await mf.settled(sf.sessionId))?.status).toBe("failed");
  });

  it("fails when the registry has no nullifier for the agent", async () => {
    const f = fakeSession("0xA000000000000000000000000000000000000006");
    const m = manager(f.session, 0n);
    const s = await m.start("ip4");
    f.complete();
    expect((await m.settled(s.sessionId))?.status).toBe("failed");
  });

  it("rate limits starts per client and ignores unknown sessions", async () => {
    const m = manager(fakeSession("0xA000000000000000000000000000000000000007").session, 9n);
    for (let i = 0; i < 5; i++) await m.start("ip5");
    await expect(m.start("ip5")).rejects.toThrow("rate_limited");
    expect(m.status("nope")).toBeUndefined();
  });
});
