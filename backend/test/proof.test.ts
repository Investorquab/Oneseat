import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import * as db from "../src/db.js";
import * as service from "../src/service.js";
import { createApp } from "../src/api.js";

/**
 * The public "proof it works" record. Every join/enter/vote decision is logged so the /proof page can show,
 * with receipts, that OneSeat turns unverified callers away and serves verified humans.
 */
describe("decisions (db)", () => {
  it("records decisions and counts them by outcome", () => {
    const c0 = db.decisionCounts();
    db.recordDecision({ action: "join", outcome: "turned_away", status: 401, channel: "agent" });
    db.recordDecision({ action: "join", outcome: "payment_required", status: 402, channel: "agent", nullifier: "5", address: "0xAAA0000000000000000000000000000000000001" });
    db.recordDecision({ action: "join", outcome: "served", status: 200, channel: "agent", nullifier: "5", address: "0xAAA0000000000000000000000000000000000001", tx: "0xtx" });
    const c1 = db.decisionCounts();
    expect(c1.turnedAway).toBe(c0.turnedAway + 1);
    expect(c1.paymentRequired).toBe(c0.paymentRequired + 1);
    expect(c1.served).toBe(c0.served + 1);
    expect(c1.total).toBe(c0.total + 3);
    // humansServed counts distinct nullifiers that were served (not raw request count).
    expect(c1.humansServed).toBeGreaterThanOrEqual(1);
  });

  it("returns the recent feed newest-first and filters per giveaway", () => {
    db.recordDecision({ action: "enter", itemId: 42, outcome: "served", status: 200, channel: "web", nullifier: "9", address: "0xBBB0000000000000000000000000000000000002" });
    db.recordDecision({ action: "enter", itemId: 42, outcome: "turned_away", status: 401, channel: "agent" });
    db.recordDecision({ action: "enter", itemId: 7, outcome: "served", status: 200, channel: "agent", nullifier: "1" });

    const recent = db.recentDecisions(5);
    expect(recent.length).toBeGreaterThan(0);
    expect(recent[0].created_at).toBeGreaterThanOrEqual(recent[recent.length - 1].created_at);

    const forG = db.decisionsForGiveaway(42);
    expect(forG.length).toBe(2);
    expect(forG.every((r) => r.action === "enter" && r.item_id === 42)).toBe(true);
  });
});

describe("proof (service)", () => {
  it("exposes totals and a privacy-safe feed (no raw nullifier)", () => {
    const p = service.proof();
    expect(p.totals.total).toBeGreaterThan(0);
    // The feed shows a shortened address or 'unverified caller', never the raw nullifier.
    for (const d of p.recent) {
      expect(d).not.toHaveProperty("nullifier");
      expect(typeof d.subject).toBe("string");
      if (d.outcome === "turned_away") expect(d.subject).toBe("unverified caller");
    }
  });
});

describe("proof HTTP API", () => {
  let server: Server;
  let base = "";
  beforeAll(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("turns an unsigned join away (401) and records it in /api/proof", async () => {
    const before = (await (await fetch(base + "/api/proof")).json()) as { totals: { turnedAway: number } };
    const r = await fetch(base + "/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
    const after = (await (await fetch(base + "/api/proof")).json()) as {
      totals: { turnedAway: number };
      recent: { action: string; outcome: string; subject: string }[];
    };
    expect(after.totals.turnedAway).toBe(before.totals.turnedAway + 1);
    expect(after.recent[0]).toMatchObject({ action: "join", outcome: "turned_away", subject: "unverified caller" });
  });

  it("serves /api/stats with the decision counts", async () => {
    const s = (await (await fetch(base + "/api/stats")).json()) as { turnedAway: number; served: number };
    expect(typeof s.turnedAway).toBe("number");
    expect(typeof s.served).toBe("number");
  });
});
