/**
 * Example OneSeat participant agent.
 *
 * Demonstrates the verified-agent flow a judge or a friend runs to test OneSeat:
 *   - whoami : show the agent's address and whether its Self Agent ID is registered
 *   - join   : activate a OneSeat seat (Self-signed; pays x402 when the backend runs live)
 *   - enter  : enter a giveaway by id
 *   - vote   : vote in a poll:  vote <pollId> <optionIndex>
 *
 * The agent signs every request with its Self Agent ID private key via `agent.fetch()`. An agent that
 * is NOT registered is turned away by the backend with 401 - that is the intended "rejection" demo.
 *
 * Env:
 *   AGENT_PRIVATE_KEY  the agent's key (testnet: register with a mock passport; mainnet: a real one)
 *   API_BASE           OneSeat API base URL (default http://localhost:8080)
 *   NETWORK            "mainnet" | "testnet" (default testnet)
 *
 * Note on x402: when the backend runs with X402_API_KEY set, POST /api/join answers 402 Payment
 * Required. Paying it needs the agent to also sign an x402 stablecoin payment - see the README for the
 * buyer wiring. In the backend's dev mode (no x402 key), join completes on the Self signature alone.
 */
import "dotenv/config"; // load examples/agent/.env if present
import { SelfAgent } from "@selfxyz/agent-sdk";
import { installX402 } from "./x402.js";

const API = (process.env.API_BASE || "http://localhost:8080").replace(/\/$/, "");
const NETWORK = (process.env.NETWORK as "mainnet" | "testnet") || "testnet";

function requireKey(): string {
  const k = process.env.AGENT_PRIVATE_KEY;
  if (!k) {
    console.error("Set AGENT_PRIVATE_KEY (your Self Agent ID agent key). See the README to register one.");
    process.exit(1);
  }
  return k;
}

async function show(res: Response) {
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  console.log(`  HTTP ${res.status}`);
  console.log("  " + JSON.stringify(body, null, 2).split("\n").join("\n  "));
  return { status: res.status, body };
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const key = requireKey();
  const agent = new SelfAgent({ privateKey: key, network: NETWORK });
  // Make the agent's requests pay x402 automatically when the backend asks (live join).
  const restoreFetch = installX402(key, NETWORK);

  console.log(`OneSeat example agent -> ${API} (${NETWORK})`);
  console.log(`Agent address: ${agent.address}`);

  try {
    switch (cmd) {
    case "whoami": {
      const registered = await agent.isRegistered();
      console.log(`Registered Self Agent ID: ${registered ? "yes" : "NO (join will be rejected with 401)"}`);
      break;
    }
    case "join": {
      console.log("Joining OneSeat (activating your seat). If the backend is live, the x402 fee is paid automatically.");
      const res = await agent.fetch(`${API}/api/join`, { method: "POST", body: JSON.stringify({}) });
      const { status, body } = await show(res);
      const b = body as { alreadyHadSeat?: boolean; charged?: boolean };
      if (status === 200 && b?.alreadyHadSeat && b?.charged === false)
        console.log("  Same human, same seat: answered before the paywall, so this agent was not charged again.");
      if (status === 401) console.log("  401: this agent has no valid Self Agent ID. That is the rejection demo.");
      if (status === 402) console.log("  402: payment could not complete. Check the agent wallet holds USDC and a little CELO for the x402 flow.");
      break;
    }
    case "enter": {
      const id = Number(args[0]);
      if (!Number.isInteger(id)) return console.error("usage: enter <giveawayId>");
      console.log(`Entering giveaway #${id}…`);
      const { status } = await show(await agent.fetch(`${API}/api/giveaways/${id}/enter`, { method: "POST", body: JSON.stringify({}) }));
      if (status === 409) console.log("  409: this human already entered (from another agent). One entry per human, refused before any payment.");
      break;
    }
    case "vote": {
      const id = Number(args[0]);
      const option = Number(args[1]);
      if (!Number.isInteger(id) || !Number.isInteger(option)) return console.error("usage: vote <pollId> <optionIndex>");
      console.log(`Voting option ${option} in poll #${id}…`);
      await show(await agent.fetch(`${API}/api/polls/${id}/vote`, { method: "POST", body: JSON.stringify({ option }) }));
      break;
    }
      default:
        console.log("commands: whoami | join | enter <giveawayId> | vote <pollId> <optionIndex>");
    }
  } finally {
    restoreFetch();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
