import { describe, it, expect } from "vitest";
import * as accounts from "../src/accounts.js";
import * as db from "../src/db.js";
import { sweepAccount, sweepAllHeld, recordAccountWinnings, type SweepChain } from "../src/sweep.js";
import { handleGiveawayCreated, handleResolved, runSweeps, type Notifier } from "../src/events.js";

const USDC = "0x01C5C0122039549AD1493B8220cABEdD739BC44E" as const;
const PK = "0x" + "cd".repeat(32);
const PAYOUT = "0x9999999999999999999999999999999999999999";

/** In-memory chain: token balances per (token, owner); transfers move balance; gas reserve configurable. */
function mockChain(opts: { reserve?: bigint } = {}) {
  const balances = new Map<string, bigint>();
  const key = (t: string, o: string) => `${t.toLowerCase()}:${o.toLowerCase()}`;
  const calls: { prepareGas: number; transfers: { pk: string; token: string; to: string; amount: bigint }[] } = {
    prepareGas: 0,
    transfers: [],
  };
  let n = 0;
  const chain: SweepChain = {
    async tokenBalance(token, owner) {
      return balances.get(key(token, owner)) ?? 0n;
    },
    async prepareGas() {
      calls.prepareGas++;
      return opts.reserve ?? 0n;
    },
    async transferToken(pk, token, to, amount) {
      calls.transfers.push({ pk, token, to, amount });
      return `0x${(++n).toString(16).padStart(64, "0")}` as `0x${string}`;
    },
    async waitForTx() {
      return undefined;
    },
  };
  return { chain, calls, fund: (t: string, o: string, v: bigint) => balances.set(key(t, o), v) };
}

function makeAccount(nullifier: string, agent: string) {
  return accounts.createAccount({ nullifier, agentAddress: agent, agentId: "1", agentPrivateKey: PK }).account;
}

describe("winnings sweep (non-custodial)", () => {
  it("holds prizes until a payout address is set, then sweeps them there", async () => {
    const agent = "0x1000000000000000000000000000000000000001";
    makeAccount("s1", agent);
    const m = mockChain();
    m.fund(USDC, agent, 500_000n);

    const wins = recordAccountWinnings({ giveawayId: 1, token: USDC, winners: [agent, "0xdead00000000000000000000000000000000beef"], perWinner: 500_000n });
    expect(wins.map((w) => w.nullifier)).toEqual(["s1"]); // only account wallets are tracked

    const first = await sweepAccount("s1", m.chain);
    expect(first.status).toBe("no_payout");
    expect(m.calls.transfers.length).toBe(0);

    accounts.setPayout("s1", PAYOUT);
    const second = await sweepAccount("s1", m.chain);
    expect(second.status).toBe("swept");
    expect(m.calls.transfers).toEqual([{ pk: PK, token: USDC.toLowerCase(), to: PAYOUT, amount: 500_000n }]);
    expect(db.heldWinnings("s1").length).toBe(0);
  });

  it("only ever sends to the payout address and holds back the fee reserve", async () => {
    const agent = "0x1000000000000000000000000000000000000002";
    makeAccount("s2", agent);
    accounts.setPayout("s2", PAYOUT);
    const m = mockChain({ reserve: 1_000n });
    m.fund(USDC, agent, 100_000n);
    recordAccountWinnings({ giveawayId: 2, token: USDC, winners: [agent], perWinner: 100_000n });
    const o = await sweepAccount("s2", m.chain);
    expect(o.status).toBe("swept");
    expect(m.calls.transfers.every((t) => t.to === PAYOUT)).toBe(true);
    expect(m.calls.transfers[0].amount).toBe(99_000n);
  });

  it("clears held winnings when the wallet is already empty, without sending", async () => {
    const agent = "0x1000000000000000000000000000000000000003";
    makeAccount("s3", agent);
    accounts.setPayout("s3", PAYOUT);
    const m = mockChain();
    recordAccountWinnings({ giveawayId: 3, token: USDC, winners: [agent], perWinner: 1n });
    const o = await sweepAccount("s3", m.chain);
    expect(o.status).toBe("nothing");
    expect(m.calls.transfers.length).toBe(0);
    expect(db.heldWinnings("s3").length).toBe(0);
  });

  it("records each prize once per giveaway", () => {
    const agent = "0x1000000000000000000000000000000000000004";
    makeAccount("s4", agent);
    expect(recordAccountWinnings({ giveawayId: 4, token: USDC, winners: [agent], perWinner: 5n }).length).toBe(1);
    expect(recordAccountWinnings({ giveawayId: 4, token: USDC, winners: [agent], perWinner: 5n }).length).toBe(0);
  });

  it("reports chain failures without marking anything swept", async () => {
    const agent = "0x1000000000000000000000000000000000000005";
    makeAccount("s5", agent);
    accounts.setPayout("s5", PAYOUT);
    const m = mockChain();
    m.fund(USDC, agent, 10n);
    m.chain.transferToken = async () => {
      throw new Error("rpc down");
    };
    recordAccountWinnings({ giveawayId: 5, token: USDC, winners: [agent], perWinner: 10n });
    const o = await sweepAccount("s5", m.chain);
    expect(o.status).toBe("error");
    expect(db.heldWinnings("s5").length).toBe(1);
  });

  it("the watcher step sweeps everyone and nudges people without a payout address once", async () => {
    const a6 = "0x1000000000000000000000000000000000000006";
    const a7 = "0x1000000000000000000000000000000000000007";
    makeAccount("s6", a6);
    makeAccount("s7", a7);
    accounts.setPayout("s6", PAYOUT);
    const m = mockChain();
    m.fund(USDC, a6, 7n);
    m.fund(USDC, a7, 7n);
    recordAccountWinnings({ giveawayId: 6, token: USDC, winners: [a6, a7], perWinner: 7n });

    const nudged: string[] = [];
    const swept: string[] = [];
    const notifier: Notifier = {
      onGiveawayLive: async () => undefined,
      onResolved: async () => undefined,
      onWon: async () => undefined,
      onPayoutNeeded: async (w) => void nudged.push(w.nullifier),
      onSwept: async (s) => void swept.push(s.nullifier),
    };
    await runSweeps(m.chain, notifier);
    await runSweeps(m.chain, notifier);
    expect(swept).toContain("s6");
    expect(nudged.filter((n) => n === "s7").length).toBe(1);
    expect((await sweepAllHeld(m.chain)).find((o) => o.nullifier === "s7")?.status).toBe("no_payout");
  });
});

describe("event handling", () => {
  it("matches a host-funded GiveawayCreated to the pending Telegram request", () => {
    db.insertPendingGiveaway({
      chat_id: "-100123",
      host_tg: "42",
      nullifier: "h1",
      token: USDC,
      prize: "500000",
      winners: 1,
      rule: 1,
      draw_block: "12345",
      title: "Group raffle",
    });
    const miss = handleGiveawayCreated({ id: 70n, token: USDC, prize: 1n, winnerCount: 1, rule: 1, drawBlock: 12345n });
    expect(miss).toBeUndefined();
    const live = handleGiveawayCreated({ id: 71n, token: USDC.toLowerCase(), prize: 500000n, winnerCount: 1, rule: 1, drawBlock: 12345n });
    expect(live?.chatId).toBe("-100123");
    expect(db.chatFor("giveaway", 71)).toBe("-100123");
    expect(db.getGiveawayMeta(71)?.title).toBe("Group raffle");
    // Matched once only.
    expect(handleGiveawayCreated({ id: 72n, token: USDC, prize: 500000n, winnerCount: 1, rule: 1, drawBlock: 12345n })).toBeUndefined();
  });

  it("a Resolved event records account winners and carries the chat to announce in", () => {
    const agent = "0x1000000000000000000000000000000000000008";
    makeAccount("e1", agent);
    db.setChatFor("giveaway", 80, "-100999");
    const { info, wins } = handleResolved({ id: 80n, seed: "0xabc", winners: [agent], perWinner: 3n, token: USDC, txHash: "0xtx" });
    expect(info.chatId).toBe("-100999");
    expect(wins).toEqual([{ nullifier: "e1", agentAddress: agent, amount: "3" }]);
  });
});
