import { expect } from "chai";
import { ethers } from "hardhat";
import { mine } from "@nomicfoundation/hardhat-network-helpers";
import type { Signer } from "ethers";

// Rule / EntryMode / State enums mirror the contract order.
const Rule = { FirstN: 0, Random: 1, SplitEqually: 2 } as const;
const EntryMode = { OffChainTap: 0, OnChainEnter: 1 } as const;
const State = { Open: 0, Resolved: 1, Cancelled: 2 } as const;

const UNIT = 1_000_000n; // 1 token at 6 decimals (USDC-like)

async function deploy() {
  const [deployer, operator, host, a1, a2, b1, c1, d1] = await ethers.getSigners();

  const Registry = await ethers.getContractFactory("MockSelfAgentRegistry");
  const registry = await Registry.deploy();

  const Token = await ethers.getContractFactory("MockERC20");
  const token = await Token.deploy("USD Coin", "USDC", 6);

  const Giveaway = await ethers.getContractFactory("OneSeatGiveaway");
  const giveaway = await Giveaway.deploy(await registry.getAddress(), await operator.getAddress());

  // Fund the host and approve the giveaway to pull prize funds.
  await token.mint(await host.getAddress(), 1000n * UNIT);
  await token.connect(host).approve(await giveaway.getAddress(), 1000n * UNIT);

  return { deployer, operator, host, a1, a2, b1, c1, d1, registry, token, giveaway };
}

/** Register `wallet` as an agent of the human identified by `nullifier` (fresh by default). */
async function register(registry: any, wallet: Signer, nullifier: bigint, fresh = true) {
  await registry.setAgent(await wallet.getAddress(), nullifier, fresh);
}

async function createGiveaway(
  giveaway: any,
  token: any,
  host: Signer,
  opts: { prize?: bigint; winnerCount?: number; rule?: number; mode?: number; drawIn?: number } = {}
) {
  const prize = opts.prize ?? 100n * UNIT;
  const winnerCount = opts.winnerCount ?? 1;
  const rule = opts.rule ?? Rule.FirstN;
  const mode = opts.mode ?? EntryMode.OnChainEnter;
  const drawIn = opts.drawIn ?? 50;
  const drawBlock = (await ethers.provider.getBlockNumber()) + drawIn;
  const tx = await giveaway
    .connect(host)
    .createGiveaway(await token.getAddress(), prize, winnerCount, rule, mode, drawBlock);
  await tx.wait();
  return { id: 1n, drawBlock, prize };
}

describe("OneSeatGiveaway", () => {
  describe("createGiveaway", () => {
    it("locks the prize in the contract", async () => {
      const { giveaway, token, host } = await deploy();
      await createGiveaway(giveaway, token, host, { prize: 100n * UNIT });
      expect(await token.balanceOf(await giveaway.getAddress())).to.equal(100n * UNIT);
    });

    it("reverts on zero token, zero prize, zero winners, or a past draw block", async () => {
      const { giveaway, token, host } = await deploy();
      const tokenAddr = await token.getAddress();
      const future = (await ethers.provider.getBlockNumber()) + 10;
      await expect(
        giveaway.connect(host).createGiveaway(ethers.ZeroAddress, UNIT, 1, Rule.FirstN, EntryMode.OnChainEnter, future)
      ).to.be.revertedWithCustomError(giveaway, "BadParams");
      await expect(
        giveaway.connect(host).createGiveaway(tokenAddr, 0n, 1, Rule.FirstN, EntryMode.OnChainEnter, future)
      ).to.be.revertedWithCustomError(giveaway, "BadParams");
      await expect(
        giveaway.connect(host).createGiveaway(tokenAddr, UNIT, 0, Rule.FirstN, EntryMode.OnChainEnter, future)
      ).to.be.revertedWithCustomError(giveaway, "BadParams");
      await expect(
        giveaway.connect(host).createGiveaway(tokenAddr, UNIT, 1, Rule.FirstN, EntryMode.OnChainEnter, 1)
      ).to.be.revertedWithCustomError(giveaway, "BadParams");
    });
  });

  describe("enter (on-chain)", () => {
    it("lets a verified human enter once and records the nullifier", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      await register(registry, a1, 1001n);
      await expect(giveaway.connect(a1).enter(1))
        .to.emit(giveaway, "Entered")
        .withArgs(1, await a1.getAddress(), 1001n);
      expect(await giveaway.usedNullifier(1, 1001n)).to.equal(true);
    });

    it("rejects an unverified agent (the demo rejection)", async () => {
      const { giveaway, token, host, a1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      // a1 is never registered in the Self registry.
      await expect(giveaway.connect(a1).enter(1)).to.be.revertedWithCustomError(giveaway, "NotHuman");
    });

    it("rejects an agent whose human proof is stale", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      await register(registry, a1, 1001n, false); // not fresh
      await expect(giveaway.connect(a1).enter(1)).to.be.revertedWithCustomError(giveaway, "NotHuman");
    });

    it("counts two wallets of the SAME person as one seat", async () => {
      const { giveaway, token, host, registry, a1, a2 } = await deploy();
      await createGiveaway(giveaway, token, host);
      // a1 and a2 are different wallets but the same human (same nullifier).
      await register(registry, a1, 1001n);
      await register(registry, a2, 1001n);
      await giveaway.connect(a1).enter(1);
      await expect(giveaway.connect(a2).enter(1)).to.be.revertedWithCustomError(giveaway, "AlreadyEntered");
      const info = await giveaway.getGiveaway(1);
      expect(info.entrantCount).to.equal(1n);
    });

    it("lets two DIFFERENT people both enter", async () => {
      const { giveaway, token, host, registry, a1, b1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      await register(registry, a1, 1001n);
      await register(registry, b1, 2002n);
      await giveaway.connect(a1).enter(1);
      await giveaway.connect(b1).enter(1);
      expect((await giveaway.getGiveaway(1)).entrantCount).to.equal(2n);
    });

    it("reverts entering an off-chain-tap giveaway directly", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      await createGiveaway(giveaway, token, host, { mode: EntryMode.OffChainTap });
      await register(registry, a1, 1001n);
      await expect(giveaway.connect(a1).enter(1)).to.be.revertedWithCustomError(giveaway, "WrongEntryMode");
    });

    it("reverts entering after the draw block", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      const { drawBlock } = await createGiveaway(giveaway, token, host, { drawIn: 5 });
      await register(registry, a1, 1001n);
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      await expect(giveaway.connect(a1).enter(1)).to.be.revertedWithCustomError(giveaway, "TooLate");
    });
  });

  describe("commitEntrants (off-chain tap)", () => {
    it("only the operator may commit", async () => {
      const { giveaway, token, host, a1 } = await deploy();
      await createGiveaway(giveaway, token, host, { mode: EntryMode.OffChainTap });
      await expect(
        giveaway.connect(a1).commitEntrants(1, [await a1.getAddress()])
      ).to.be.revertedWithCustomError(giveaway, "NotOperator");
    });

    it("skips non-humans and collapses duplicate people to one seat", async () => {
      const { giveaway, token, host, operator, registry, a1, a2, b1 } = await deploy();
      await createGiveaway(giveaway, token, host, { mode: EntryMode.OffChainTap });
      await register(registry, a1, 1001n);
      await register(registry, a2, 1001n); // same person as a1
      await register(registry, b1, 2002n);
      const unverified = ethers.Wallet.createRandom().address;
      await giveaway
        .connect(operator)
        .commitEntrants(1, [await a1.getAddress(), await a2.getAddress(), await b1.getAddress(), unverified]);
      // a1 + b1 only (a2 duplicate person, unverified skipped).
      expect((await giveaway.getGiveaway(1)).entrantCount).to.equal(2n);
    });
  });

  describe("resolve", () => {
    it("reverts before the draw block", async () => {
      const { giveaway, token, host } = await deploy();
      await createGiveaway(giveaway, token, host);
      await expect(giveaway.resolve(1)).to.be.revertedWithCustomError(giveaway, "TooEarly");
    });

    it("FirstN pays the first entrant and is permissionless", async () => {
      const { giveaway, token, host, registry, a1, b1, d1 } = await deploy();
      const { drawBlock } = await createGiveaway(giveaway, token, host, {
        prize: 100n * UNIT,
        winnerCount: 1,
        rule: Rule.FirstN,
        drawIn: 10,
      });
      await register(registry, a1, 1001n);
      await register(registry, b1, 2002n);
      await giveaway.connect(a1).enter(1);
      await giveaway.connect(b1).enter(1);
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      // d1 (a stranger) resolves it - no trusted party.
      await giveaway.connect(d1).resolve(1);
      expect(await token.balanceOf(await a1.getAddress())).to.equal(100n * UNIT);
      expect((await giveaway.getGiveaway(1)).state).to.equal(State.Resolved);
    });

    it("SplitEqually pays every entrant an equal share", async () => {
      const { giveaway, token, host, registry, a1, b1 } = await deploy();
      const { drawBlock } = await createGiveaway(giveaway, token, host, {
        prize: 100n * UNIT,
        rule: Rule.SplitEqually,
        drawIn: 10,
      });
      await register(registry, a1, 1001n);
      await register(registry, b1, 2002n);
      await giveaway.connect(a1).enter(1);
      await giveaway.connect(b1).enter(1);
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      await giveaway.resolve(1);
      expect(await token.balanceOf(await a1.getAddress())).to.equal(50n * UNIT);
      expect(await token.balanceOf(await b1.getAddress())).to.equal(50n * UNIT);
    });

    it("returns the whole prize to the host when nobody entered", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      const { drawBlock } = await createGiveaway(giveaway, token, host, { prize: 100n * UNIT, drawIn: 5 });
      await register(registry, a1, 1001n); // registered but never enters
      const before = await token.balanceOf(await host.getAddress());
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      await giveaway.resolve(1);
      expect(await token.balanceOf(await host.getAddress())).to.equal(before + 100n * UNIT);
    });

    it("skips a winner who lost their proof and returns the share to the host", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      const { drawBlock } = await createGiveaway(giveaway, token, host, {
        prize: 100n * UNIT,
        rule: Rule.SplitEqually,
        drawIn: 10,
      });
      await register(registry, a1, 1001n);
      await giveaway.connect(a1).enter(1);
      // a1 deregisters before resolution.
      await registry.clearAgent(await a1.getAddress());
      const hostBefore = await token.balanceOf(await host.getAddress());
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      await giveaway.resolve(1);
      expect(await token.balanceOf(await a1.getAddress())).to.equal(0n);
      expect(await token.balanceOf(await host.getAddress())).to.equal(hostBefore + 100n * UNIT);
    });

    it("Random draw is recomputable off-chain from the seed", async () => {
      const { giveaway, token, host, registry, a1, b1, c1, d1 } = await deploy();
      const people = [a1, b1, c1, d1];
      const { drawBlock } = await createGiveaway(giveaway, token, host, {
        prize: 100n * UNIT,
        winnerCount: 2,
        rule: Rule.Random,
        drawIn: 12,
      });
      const entrants: string[] = [];
      for (let i = 0; i < people.length; i++) {
        await register(registry, people[i], 1000n + BigInt(i));
        await giveaway.connect(people[i]).enter(1);
        entrants.push(await people[i].getAddress());
      }
      await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
      const tx = await giveaway.resolve(1);
      const receipt = await tx.wait();
      const resolved = receipt!.logs
        .map((l: any) => {
          try {
            return giveaway.interface.parseLog(l);
          } catch {
            return null;
          }
        })
        .find((p: any) => p && p.name === "Resolved");
      const seed = BigInt(resolved!.args.seed);
      const onChainWinners: string[] = resolved!.args.winners;

      // Recompute the same partial Fisher-Yates in JS.
      const arr = [...entrants];
      const coder = ethers.AbiCoder.defaultAbiCoder();
      const expected: string[] = [];
      for (let i = 0; i < 2; i++) {
        const h = BigInt(ethers.keccak256(coder.encode(["uint256", "uint256"], [seed, i])));
        const j = i + Number(h % BigInt(arr.length - i));
        [arr[i], arr[j]] = [arr[j], arr[i]];
        expected.push(arr[i]);
      }
      expect(onChainWinners.map((w) => w.toLowerCase())).to.deep.equal(expected.map((w) => w.toLowerCase()));
    });
  });

  describe("cancel", () => {
    it("lets the host reclaim before anyone enters", async () => {
      const { giveaway, token, host } = await deploy();
      await createGiveaway(giveaway, token, host, { prize: 100n * UNIT });
      const before = await token.balanceOf(await host.getAddress());
      await giveaway.connect(host).cancel(1);
      expect(await token.balanceOf(await host.getAddress())).to.equal(before + 100n * UNIT);
      expect((await giveaway.getGiveaway(1)).state).to.equal(State.Cancelled);
    });

    it("reverts cancel once someone has entered", async () => {
      const { giveaway, token, host, registry, a1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      await register(registry, a1, 1001n);
      await giveaway.connect(a1).enter(1);
      await expect(giveaway.connect(host).cancel(1)).to.be.revertedWithCustomError(giveaway, "HasEntrants");
    });

    it("reverts cancel from a non-host", async () => {
      const { giveaway, token, host, a1 } = await deploy();
      await createGiveaway(giveaway, token, host);
      await expect(giveaway.connect(a1).cancel(1)).to.be.revertedWithCustomError(giveaway, "NotHost");
    });
  });
});
