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

describe("team vs independent split", () => {
  it("counts a teammate's second agent as team, and anyone else as independent", () => {
    const TEAM = "0x8270c894048426Bde44D902156aE5C0324AA7F4e";
    // The teammate acts through the team wallet once, then through a second agent (same nullifier).
    db.recordDecision({ action: "join", outcome: "served", status: 200, channel: "agent", nullifier: "t1", address: TEAM, tx: "0xa" });
    db.recordDecision({ action: "enter", itemId: 5, outcome: "served", status: 200, channel: "agent", nullifier: "t1", address: "0x1111111111111111111111111111111111111111" });
    // An outside person, paying once over x402 and entering once for free.
    db.recordDecision({ action: "join", outcome: "served", status: 200, channel: "agent", nullifier: "o1", address: "0x2222222222222222222222222222222222222222", tx: "0xb" });
    db.recordDecision({ action: "enter", itemId: 5, outcome: "served", status: 200, channel: "web", nullifier: "o1", address: "0x2222222222222222222222222222222222222222" });
    const s = db.teamSplit([TEAM]);
    expect(s.teamNullifiers.has("t1")).toBe(true);
    expect(s.teamNullifiers.has("o1")).toBe(false);
    expect(s.humans.team).toBeGreaterThanOrEqual(1);
    expect(s.humans.independent).toBeGreaterThanOrEqual(1);
    expect(s.x402Payments.independent).toBeGreaterThanOrEqual(1);
    // The public feed marks team rows and never exposes the nullifier.
    const p = service.proof();
    expect(p.split.humans.team).toBe(s.humans.team);
    const outside = p.recent.find((d) => d.subject === "0x2222…2222");
    expect(outside?.team).toBe(false);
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

/**
 * Replay safety over HTTP. SDK-level replay protection is off because the x402 flow re-sends the same signed
 * request once (402 → retried with payment); this proves the replay cannot grant anything extra, because a
 * seat is idempotent on the human nullifier. (The x402 payment itself is single-use via EIP-3009.)
 */
describe("replay / idempotency over HTTP (Self-signed)", () => {
  let server: Server;
  let base = "";
  const NULL = "909090909";
  beforeAll(() => {
    // Inject a gate that simulates one verified human, so we can replay the SAME signed request twice.
    const stubGate = () => (req: any, _res: any, next: any) => {
      req.agent = { address: "0x8270c894048426Bde44D902156aE5C0324AA7F4e", agentId: 7n, nullifier: BigInt(NULL) };
      next();
    };
    server = createApp({ requireHuman: stubGate as unknown as typeof import("../src/self.js").requireHuman }).listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("a replayed signed join yields ONE seat, not two", async () => {
    const before = db.seatCount();
    const post = () => fetch(base + "/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const r1 = await post();
    const j1 = (await r1.json()) as { alreadyHadSeat: boolean };
    const r2 = await post(); // replay: identical request
    const j2 = (await r2.json()) as { alreadyHadSeat: boolean };
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(j1.alreadyHadSeat).toBe(false);
    expect(j2.alreadyHadSeat).toBe(true); // the replay is recognised as the same human
    expect(db.seatCount()).toBe(before + 1); // exactly one new seat, never two
    expect(db.getSeat(NULL)).toBeTruthy();
  });

  it("a second agent of the same person gets the same seat back, before the paywall, with no second charge", async () => {
    // Same nullifier as above, so this human already holds a seat.
    const r = await fetch(base + "/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const j = (await r.json()) as { alreadyHadSeat: boolean; charged?: boolean; seat?: { nullifier: string } };
    expect(r.status).toBe(200);
    expect(j.alreadyHadSeat).toBe(true);
    expect(j.charged).toBe(false); // answered before the x402 paywall: never a 402, never a settlement
    expect(j.seat?.nullifier).toBe(NULL);
  });

  it("refuses a second entry by the same person with 409 before the paywall", async () => {
    db.addTapEntry(77, NULL, "0x8270c894048426Bde44D902156aE5C0324AA7F4e");
    const r = await fetch(base + "/api/giveaways/77/enter", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ ok: false, reason: "already_entered", limit: "one entry per human" });
  });
});
