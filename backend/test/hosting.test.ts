import { describe, it, expect } from "vitest";
import { decodeFunctionData, parseUnits } from "viem";

// config is read at import time, so set the contract address first and import dynamically.
process.env.GIVEAWAY_ADDRESS = "0xFf0C249DfC904E8088E02524870f5967C508C650";
process.env.ATTRIBUTION_CODE = "";

describe("host funding transactions (Telegram /giveaway)", () => {
  it("builds approve + createGiveaway in off-chain-tap mode for the host's own wallet", async () => {
    const chain = await import("../src/chain.js");
    const { giveawayAbi, erc20Abi, EntryMode, Rule } = await import("../src/abi.js");
    const { config } = await import("../src/config.js");
    const prize = parseUnits("0.5", 6);
    const [approve, create] = chain.hostFundingTxs({
      token: config.usdc.address,
      prize,
      winnerCount: 2,
      rule: Rule.Random,
      entryMode: EntryMode.OffChainTap,
      drawBlock: 123456n,
    });

    expect(approve.to).toBe(config.usdc.address);
    expect(approve.value).toBe("0");
    const a = decodeFunctionData({ abi: erc20Abi, data: approve.data });
    expect(a.functionName).toBe("approve");
    expect(a.args).toEqual([config.giveawayAddress, prize]);

    expect(create.to).toBe(config.giveawayAddress);
    const c = decodeFunctionData({ abi: giveawayAbi, data: create.data });
    expect(c.functionName).toBe("createGiveaway");
    expect(c.args).toEqual([config.usdc.address, prize, 2, Rule.Random, EntryMode.OffChainTap, 123456n]);
  }, 30_000); // dynamic imports of the chain stack are slow on a loaded machine
});
