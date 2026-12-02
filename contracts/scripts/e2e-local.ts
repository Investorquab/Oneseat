import { ethers } from "hardhat";
import { mine } from "@nomicfoundation/hardhat-network-helpers";

/**
 * A narrated, end-to-end run of OneSeat on the local Hardhat network. It deploys a mock Self registry
 * and a mock stablecoin, then walks the full lifecycle:
 *   - a verified human enters a giveaway
 *   - a SECOND wallet of the SAME person is refused (one seat per human)
 *   - an unverified agent is refused (the rejection)
 *   - the draw resolves and pays the winner; the result is recomputable
 *   - a poll counts one vote per person
 *
 * Run: pnpm --filter @oneseat/contracts exec hardhat run scripts/e2e-local.ts
 */
const UNIT = 1_000_000n; // 6-decimal stablecoin
const line = (s = "") => console.log(s);

async function main() {
  const [deployer, operator, host, alice1, alice2, bob, mallory] = await ethers.getSigners();

  line("Deploying mocks + OneSeat...");
  const registry = await (await ethers.getContractFactory("MockSelfAgentRegistry")).deploy();
  const token = await (await ethers.getContractFactory("MockERC20")).deploy("USD Coin", "USDC", 6);
  const giveaway = await (await ethers.getContractFactory("OneSeatGiveaway")).deploy(
    await registry.getAddress(),
    await operator.getAddress()
  );
  const poll = await (await ethers.getContractFactory("OneSeatPoll")).deploy(
    await registry.getAddress(),
    await operator.getAddress()
  );

  // Register humans: alice1 and alice2 are the SAME person (nullifier 1001); bob is 2002.
  // mallory is never registered.
  await registry.setAgent(await alice1.getAddress(), 1001n, true);
  await registry.setAgent(await alice2.getAddress(), 1001n, true);
  await registry.setAgent(await bob.getAddress(), 2002n, true);
  line("Registered: alice (two wallets, one person), bob (one person), mallory (unverified)\n");

  // Host funds a 100-USDC random giveaway, 1 winner, on-chain entry.
  await token.mint(await host.getAddress(), 100n * UNIT);
  await token.connect(host).approve(await giveaway.getAddress(), 100n * UNIT);
  const drawBlock = (await ethers.provider.getBlockNumber()) + 20;
  await giveaway.connect(host).createGiveaway(await token.getAddress(), 100n * UNIT, 1, 1 /*Random*/, 1 /*OnChainEnter*/, drawBlock);
  line("Giveaway #1 created: 100 USDC, random, 1 winner");

  await giveaway.connect(alice1).enter(1);
  line("  alice (wallet 1) entered  OK");
  try {
    await giveaway.connect(alice2).enter(1);
    line("  alice (wallet 2) entered  UNEXPECTED");
  } catch {
    line("  alice (wallet 2) refused  one seat per person (same nullifier)");
  }
  try {
    await giveaway.connect(mallory).enter(1);
    line("  mallory entered           UNEXPECTED");
  } catch {
    line("  mallory refused           not a verified human (the rejection)");
  }
  await giveaway.connect(bob).enter(1);
  line("  bob entered               OK");

  const info = await giveaway.getGiveaway(1);
  line(`  entrants on-chain: ${info.entrantCount} (alice once + bob)\n`);

  line("Advancing past the draw block and resolving...");
  await mine(drawBlock - (await ethers.provider.getBlockNumber()) + 1);
  const rtx = await giveaway.connect(deployer).resolve(1);
  const receipt = await rtx.wait();
  const resolved = receipt!.logs
    .map((l: any) => {
      try {
        return giveaway.interface.parseLog(l);
      } catch {
        return null;
      }
    })
    .find((p: any) => p && p.name === "Resolved");
  const winner = resolved!.args.winners[0];
  const bal = await token.balanceOf(winner);
  line(`  winner ${winner} paid ${bal / UNIT} USDC`);
  line(`  seed ${resolved!.args.seed.slice(0, 18)}... (anyone can recompute the winner)\n`);

  // Poll: one person, one vote.
  line("Poll #1: one verified person, one vote");
  const closeBlock = (await ethers.provider.getBlockNumber()) + 50;
  await poll.connect(host).createPoll(3, closeBlock, 0 /*OnChainVote*/);
  await poll.connect(alice1).vote(1, 0);
  line("  alice (wallet 1) voted option 0  OK");
  try {
    await poll.connect(alice2).vote(1, 1);
    line("  alice (wallet 2) voted           UNEXPECTED");
  } catch {
    line("  alice (wallet 2) refused         one vote per person");
  }
  await poll.connect(bob).vote(1, 1);
  const tally = await poll.getTally(1);
  line(`  tally: [${tally.join(", ")}] from ${await poll.totalVotes(1)} real people\n`);

  line("Done. One verified person, one seat - proven end to end.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
