import { describe, it, expect } from "vitest";
import * as db from "../src/db.js";

/**
 * The backend's "one seat / one entry / one vote per real person" guarantee lives in these keyed-by-
 * nullifier tables. (The contracts enforce the same thing on-chain; this is the service-layer twin.)
 */
describe("seats", () => {
  it("records a seat once per nullifier and is idempotent", () => {
    const n = "11111";
    expect(db.hasSeat(n)).toBe(false);
    db.recordSeat(n, "0xabc", "7", "0xtx");
    expect(db.hasSeat(n)).toBe(true);
    const before = db.seatCount();
    // Same person activating again (e.g. a second wallet) does not create a second seat.
    db.recordSeat(n, "0xdef", "8");
    expect(db.seatCount()).toBe(before);
    const seat = db.getSeat(n)!;
    expect(seat.address).toBe("0xabc"); // first activation kept
  });
});

describe("tap entries", () => {
  it("accepts one entry per person and rejects duplicates", () => {
    const gid = 1;
    expect(db.addTapEntry(gid, "nA", "0xA")).toBe(true);
    expect(db.addTapEntry(gid, "nB", "0xB")).toBe(true);
    // Same person (same nullifier), different wallet → rejected.
    expect(db.addTapEntry(gid, "nA", "0xA2")).toBe(false);
    const pending = db.pendingEntries(gid);
    expect(pending.length).toBe(2);
    expect(db.giveawaysWithPendingEntries()).toContain(gid);
    db.markEntriesCommitted(gid, "0xtx");
    expect(db.pendingEntries(gid).length).toBe(0);
  });

  it("keeps entries separate per giveaway", () => {
    expect(db.addTapEntry(2, "nA", "0xA")).toBe(true);
    expect(db.addTapEntry(3, "nA", "0xA")).toBe(true); // same person can enter a different giveaway
  });

  it("commits pending entries in arrival order, not nullifier order (FirstN fairness)", () => {
    const gid = 9;
    db.addTapEntry(gid, "999", "0xFirst");
    db.addTapEntry(gid, "100", "0xSecond");
    db.addTapEntry(gid, "500", "0xThird");
    expect(db.pendingEntries(gid).map((e) => e.address)).toEqual(["0xFirst", "0xSecond", "0xThird"]);
  });

  it("only marks the entries that were sent as committed", () => {
    const gid = 10;
    db.addTapEntry(gid, "a1", "0xA1");
    const sent = db.pendingEntries(gid).map((e) => e.nullifier);
    db.addTapEntry(gid, "a2", "0xA2"); // arrives while the commit tx is mining
    db.markEntriesCommitted(gid, "0xtx", sent);
    expect(db.pendingEntries(gid).map((e) => e.nullifier)).toEqual(["a2"]);
  });
});

describe("tap votes", () => {
  it("accepts one vote per person and rejects duplicates", () => {
    const pid = 1;
    expect(db.addTapVote(pid, "nA", "0xA", 0)).toBe(true);
    expect(db.addTapVote(pid, "nA", "0xA2", 1)).toBe(false); // same person, no second vote
    expect(db.addTapVote(pid, "nB", "0xB", 1)).toBe(true);
    expect(db.pendingVotes(pid).length).toBe(2);
    expect(db.pollsWithPendingVotes()).toContain(pid);
    db.markVotesCommitted(pid, "0xtx");
    expect(db.pendingVotes(pid).length).toBe(0);
  });
});

describe("meta", () => {
  it("stores giveaway and poll labels", () => {
    db.setGiveawayMeta(1, "Launch passes", "50 passes for the launch");
    expect(db.getGiveawayMeta(1)).toMatchObject({ title: "Launch passes", description: "50 passes for the launch", visibility: "public" });
    // A private giveaway stores a share token the public view never exposes.
    db.setGiveawayMeta(2, "VIP drop", "", { visibility: "private", joinToken: "tok123", host: "0xabc" });
    expect(db.getGiveawayMeta(2)).toMatchObject({ visibility: "private", joinToken: "tok123", host: "0xabc" });
    db.setPollMeta(1, "Best feature?", ["A", "B", "C"]);
    expect(db.getPollMeta(1)).toEqual({ question: "Best feature?", options: ["A", "B", "C"] });
  });
});
