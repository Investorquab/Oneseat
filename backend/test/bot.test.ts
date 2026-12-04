import { describe, it, expect } from "vitest";
import * as accounts from "../src/accounts.js";
import { durationToBlocks, esc, kv, parseDuration, parsePollArgs, parseRule, reasonText } from "../src/bot-helpers.js";
import { Rule } from "../src/abi.js";

describe("bot command parsing", () => {
  it("parses durations, rules and key=value args", () => {
    expect(parseDuration("60m")).toBe(3600);
    expect(parseDuration("2h")).toBe(7200);
    expect(parseDuration("1d")).toBe(86400);
    expect(parseDuration("45")).toBe(45);
    expect(parseDuration("0m")).toBeNull();
    expect(parseDuration("soon")).toBeNull();
    expect(parseRule("random")).toBe(Rule.Random);
    expect(parseRule("first")).toBe(Rule.FirstN);
    expect(parseRule("split")).toBe(Rule.SplitEqually);
    expect(parseRule("lottery")).toBeNull();
    expect(kv("amount=0.5 winners=1 rule=random duration=60m")).toEqual({ amount: "0.5", winners: "1", rule: "random", duration: "60m" });
  });

  it("turns a duration into a draw distance in blocks", () => {
    expect(durationToBlocks(3600, 1)).toBe(3600n);
    expect(durationToBlocks(10, 5)).toBe(2n);
    expect(durationToBlocks(1, 5)).toBe(1n);
  });

  it("parses /poll arguments", () => {
    expect(parsePollArgs("Best chain? | Celo | Other | dur=2h")).toEqual({ question: "Best chain?", options: ["Celo", "Other"], durationSeconds: 7200 });
    expect(parsePollArgs("Q | only one")).toEqual({ error: "usage" });
    expect("error" in parsePollArgs("Q | a | b | dur=never")).toBe(true);
  });

  it("gives friendly alerts and escapes HTML", () => {
    expect(reasonText("already_entered", "enter")).toMatch(/already entered/);
    expect(reasonText("weird", "vote")).toMatch(/Could not vote/);
    expect(esc("<b>&")).toBe("&lt;b&gt;&amp;");
  });
});

describe("telegram linking", () => {
  it("links a Telegram id to an account by account key", () => {
    const { accountKey } = accounts.createAccount({
      nullifier: "tg1",
      agentAddress: "0xD000000000000000000000000000000000000001",
      agentId: "1",
      agentPrivateKey: "0x" + "34".repeat(32),
    });
    expect(accounts.accountForTelegram(1001)).toBeUndefined();
    expect(accounts.linkTelegramAccount(1001, accounts.newAccountKey())).toBeUndefined();
    expect(accounts.linkTelegramAccount(1001, accountKey)?.nullifier).toBe("tg1");
    expect(accounts.accountForTelegram(1001)?.nullifier).toBe("tg1");
    // A second Telegram account of the same person maps to the same seat.
    accounts.linkTelegramAccount(1002, accountKey);
    expect(accounts.accountForTelegram(1002)?.nullifier).toBe("tg1");
  });
});
