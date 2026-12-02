import { expect } from "chai";
import { ethers } from "hardhat";
import { mine } from "@nomicfoundation/hardhat-network-helpers";
import type { Signer } from "ethers";

const Mode = { OnChainVote: 0, OffChainTap: 1 } as const;

async function deploy() {
  const [deployer, operator, host, a1, a2, b1, c1] = await ethers.getSigners();
  const Registry = await ethers.getContractFactory("MockSelfAgentRegistry");
  const registry = await Registry.deploy();
  const Poll = await ethers.getContractFactory("OneSeatPoll");
  const poll = await Poll.deploy(await registry.getAddress(), await operator.getAddress());
  return { deployer, operator, host, a1, a2, b1, c1, registry, poll };
}

async function register(registry: any, wallet: Signer, nullifier: bigint, fresh = true) {
  await registry.setAgent(await wallet.getAddress(), nullifier, fresh);
}

async function createPoll(poll: any, host: Signer, opts: { options?: number; mode?: number; closeIn?: number } = {}) {
  const options = opts.options ?? 3;
  const mode = opts.mode ?? Mode.OnChainVote;
  const closeBlock = (await ethers.provider.getBlockNumber()) + (opts.closeIn ?? 50);
  await (await poll.connect(host).createPoll(options, closeBlock, mode)).wait();
  return { id: 1n, closeBlock };
}

describe("OneSeatPoll", () => {
  describe("createPoll", () => {
    it("reverts with fewer than 2 or more than 32 options, or a past close block", async () => {
      const { poll, host } = await deploy();
      const future = (await ethers.provider.getBlockNumber()) + 10;
      await expect(poll.connect(host).createPoll(1, future, Mode.OnChainVote)).to.be.revertedWithCustomError(
        poll,
        "BadParams"
      );
      await expect(poll.connect(host).createPoll(33, future, Mode.OnChainVote)).to.be.revertedWithCustomError(
        poll,
        "BadParams"
      );
      await expect(poll.connect(host).createPoll(3, 1, Mode.OnChainVote)).to.be.revertedWithCustomError(
        poll,
        "BadParams"
      );
    });
  });

  describe("vote (on-chain)", () => {
    it("records a verified human's vote in the tally", async () => {
      const { poll, host, registry, a1 } = await deploy();
      await createPoll(poll, host);
      await register(registry, a1, 1001n);
      await expect(poll.connect(a1).vote(1, 2))
        .to.emit(poll, "Voted")
        .withArgs(1, 1001n, 2);
      const tally = await poll.getTally(1);
      expect(tally[2]).to.equal(1n);
      expect(await poll.totalVotes(1)).to.equal(1n);
    });

    it("rejects an unverified agent", async () => {
      const { poll, host, a1 } = await deploy();
      await createPoll(poll, host);
      await expect(poll.connect(a1).vote(1, 0)).to.be.revertedWithCustomError(poll, "NotHuman");
    });

    it("counts two wallets of the same person as one vote", async () => {
      const { poll, host, registry, a1, a2 } = await deploy();
      await createPoll(poll, host);
      await register(registry, a1, 1001n);
      await register(registry, a2, 1001n); // same person
      await poll.connect(a1).vote(1, 0);
      await expect(poll.connect(a2).vote(1, 1)).to.be.revertedWithCustomError(poll, "AlreadyVoted");
      expect(await poll.totalVotes(1)).to.equal(1n);
    });

    it("reverts a bad option", async () => {
      const { poll, host, registry, a1 } = await deploy();
      await createPoll(poll, host, { options: 3 });
      await register(registry, a1, 1001n);
      await expect(poll.connect(a1).vote(1, 3)).to.be.revertedWithCustomError(poll, "BadOption");
    });

    it("reverts after the poll closes", async () => {
      const { poll, host, registry, a1 } = await deploy();
      const { closeBlock } = await createPoll(poll, host, { closeIn: 5 });
      await register(registry, a1, 1001n);
      await mine(closeBlock - (await ethers.provider.getBlockNumber()) + 1);
      await expect(poll.connect(a1).vote(1, 0)).to.be.revertedWithCustomError(poll, "Closed");
    });
  });

  describe("commitVotes (off-chain tap)", () => {
    it("only the operator may commit", async () => {
      const { poll, host, a1 } = await deploy();
      await createPoll(poll, host, { mode: Mode.OffChainTap });
      await expect(poll.connect(a1).commitVotes(1, [await a1.getAddress()], [0])).to.be.revertedWithCustomError(
        poll,
        "NotOperator"
      );
    });

    it("tallies verified voters and skips non-humans and duplicate people", async () => {
      const { poll, host, operator, registry, a1, a2, b1 } = await deploy();
      await createPoll(poll, host, { mode: Mode.OffChainTap });
      await register(registry, a1, 1001n);
      await register(registry, a2, 1001n); // same person as a1
      await register(registry, b1, 2002n);
      const unverified = ethers.Wallet.createRandom().address;
      await poll
        .connect(operator)
        .commitVotes(
          1,
          [await a1.getAddress(), await a2.getAddress(), await b1.getAddress(), unverified],
          [0, 1, 0, 2]
        );
      // a1 -> option 0, b1 -> option 0; a2 (dup person) and unverified skipped.
      const tally = await poll.getTally(1);
      expect(tally[0]).to.equal(2n);
      expect(tally[1]).to.equal(0n);
      expect(await poll.totalVotes(1)).to.equal(2n);
    });

    it("reverts on mismatched voters/options lengths", async () => {
      const { poll, host, operator, registry, a1 } = await deploy();
      await createPoll(poll, host, { mode: Mode.OffChainTap });
      await register(registry, a1, 1001n);
      await expect(
        poll.connect(operator).commitVotes(1, [await a1.getAddress()], [0, 1])
      ).to.be.revertedWithCustomError(poll, "BadParams");
    });
  });
});
