import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploys OneSeatGiveaway and OneSeatPoll, pointed at the real Self Agent ID registry on the
 * selected Celo network. Writes the addresses to deployments/<network>.json for the backend/web.
 *
 * Required env:
 *   SELF_AGENT_REGISTRY  Self Agent ID registry on this network
 *   OPERATOR_ADDRESS     backend wallet allowed to submit off-chain-tap entrants/votes
 */

// Known Self Agent ID registry addresses, used if SELF_AGENT_REGISTRY is not set.
const DEFAULT_REGISTRY: Record<number, string> = {
  42220: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944", // Celo mainnet
  11142220: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379", // Celo Sepolia
};

async function main() {
  const [deployer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);

  const registry = process.env.SELF_AGENT_REGISTRY || DEFAULT_REGISTRY[chainId];
  const operator = process.env.OPERATOR_ADDRESS || (await deployer.getAddress());

  if (!registry) throw new Error(`No Self registry for chainId ${chainId}; set SELF_AGENT_REGISTRY`);

  console.log(`Network:   ${network.name} (chainId ${chainId})`);
  console.log(`Deployer:  ${await deployer.getAddress()}`);
  console.log(`Registry:  ${registry}`);
  console.log(`Operator:  ${operator}`);

  const Giveaway = await ethers.getContractFactory("OneSeatGiveaway");
  const giveaway = await Giveaway.deploy(registry, operator);
  await giveaway.waitForDeployment();
  console.log(`OneSeatGiveaway: ${await giveaway.getAddress()}`);

  const Poll = await ethers.getContractFactory("OneSeatPoll");
  const poll = await Poll.deploy(registry, operator);
  await poll.waitForDeployment();
  console.log(`OneSeatPoll:     ${await poll.getAddress()}`);

  const out = {
    chainId,
    network: network.name,
    registry,
    operator,
    giveaway: await giveaway.getAddress(),
    poll: await poll.getAddress(),
    deployedAt: new Date().toISOString(),
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nSaved ${file}`);
  console.log("\nVerify with:");
  console.log(`  pnpm exec hardhat verify --network ${network.name} ${out.giveaway} ${registry} ${operator}`);
  console.log(`  pnpm exec hardhat verify --network ${network.name} ${out.poll} ${registry} ${operator}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
