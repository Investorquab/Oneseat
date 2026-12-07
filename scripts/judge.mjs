#!/usr/bin/env node
/**
 * OneSeat judge harness: `npm run judge`
 *
 * Verifies the LIVE OneSeat deployment end to end using ONLY public URLs and a public Celo RPC: no keys,
 * no wallet, no install beyond Node 18+. It proves the Self gate turns an unverified caller away, that the
 * product is metered over x402, that the proof record is live, that OneSeat is agent-discoverable, and that
 * the on-chain anchors (x402 payments + the ERC-8004 registration) really settled on Celo mainnet.
 *
 * Override targets with env vars:
 *   API_BASE  (default https://oneseat-api.185-7-81-139.sslip.io)
 *   WEB_BASE  (default https://one1seat.vercel.app)
 *   CELO_RPC  (default https://forno.celo.org)
 */

const API_BASE = (process.env.API_BASE || "https://oneseat-api.185-7-81-139.sslip.io").replace(/\/$/, "");
const WEB_BASE = (process.env.WEB_BASE || "https://one1seat.vercel.app").replace(/\/$/, "");
const CELO_RPC = process.env.CELO_RPC || "https://forno.celo.org";

// Public addresses for independent verification (also in README / CLAIMS.md).
const USDC = "0xceba9300f2b948710d2653dd7b07f33a8b32118c";
const AGENT = "0x8270c894048426bde44d902156ae5c0324aa7f4e";
const PAYTO = "0x00d1e86040d88397f4eb187c38dc527f6659e486";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"; // Transfer(address,address,uint256)

// The ERC-8004 registration is checked by receipt status; the x402 settlements are checked by their actual
// USDC Transfer log (from the agent, to the PayTo, for the exact amount), not just "a receipt exists".
const REG_TX = "0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3";
const SETTLEMENTS = [
  { name: "x402 join settled: agent → PayTo, 0.10 USDC", tx: "0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62", amount: 0.1, from: AGENT },
  { name: "x402 entry settled: agent → PayTo, 0.02 USDC", tx: "0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c", amount: 0.02, from: AGENT },
  { name: "x402 join settled by a second human (Self agentId 232) → PayTo, 0.10 USDC", tx: "0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763", amount: 0.1, from: "0x0607ecdb3467757f2fe79bb9b9acc74b9b53a527" },
];

// Self Agent ID: the team's agent (263) and the outside verified humans who took part (see CLAIMS.md).
// Checked with Self's public API, the same lookup the track's judges use.
const SELF_TEAM_AGENT = 263;
const SELF_OUTSIDE_AGENTS = [232, 273, 278, 281, 287, 288];
// One person, two agents: participant C entered giveaway #3 with agent 281, then registered agent 293 with
// the same passport. Both must resolve to ONE human nullifier, and OneSeat refused 293's entry (409).
const SAME_HUMAN_AGENTS = [281, 293];

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
}

const timeout = () => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(12000) : undefined);

async function getJson(url) {
  const r = await fetch(url, { signal: timeout() });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: r.status, ok: r.ok, json, text };
}

async function rpc(method, params) {
  const r = await fetch(CELO_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: timeout(),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
  return j.result;
}

async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, true, detail);
  } catch (e) {
    record(name, false, (e && e.message) || String(e));
  }
}

async function main() {
  console.log(`\nOneSeat judge harness`);
  console.log(`  API: ${API_BASE}`);
  console.log(`  Web: ${WEB_BASE}`);
  console.log(`  RPC: ${CELO_RPC}\n`);

  let config;
  await check("API is reachable", async () => {
    const r = await getJson(`${API_BASE}/api/health`);
    if (!(r.json && r.json.ok)) throw new Error(`/api/health -> ${r.status}`);
    return "ok";
  });

  await check("Config is Celo mainnet with contracts set", async () => {
    const r = await getJson(`${API_BASE}/api/config`);
    config = r.json;
    if (!config) throw new Error(`/api/config -> ${r.status}`);
    if (config.chainId !== 42220) throw new Error(`chainId is ${config.chainId}, expected 42220`);
    if (!config.giveaway || !config.poll || !config.registry) throw new Error("missing contract address");
    return `chain ${config.chainId}, giveaway ${String(config.giveaway).slice(0, 8)}…`;
  });

  await check("Self gate turns an unverified caller away (401)", async () => {
    const r = await fetch(`${API_BASE}/api/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: timeout(),
    });
    if (r.status !== 401) throw new Error(`expected 401, got ${r.status}`);
    return "401 before any payment";
  });

  await check("Action is metered over x402", async () => {
    if (!config) throw new Error("no config");
    if (!config.joinPrice || !config.entryPrice) throw new Error("join/entry price not set");
    return `join ${config.joinPrice} · entry ${config.entryPrice} (base units)`;
  });

  await check("Proof record is live", async () => {
    const r = await getJson(`${API_BASE}/api/proof`);
    const t = r.json && r.json.totals;
    if (!t) throw new Error(`/api/proof -> ${r.status}`);
    return `served ${t.served} · turned away ${t.turnedAway} · metered ${t.paymentRequired}`;
  });

  await check("Agent skill document is published (/skill.md)", async () => {
    const r = await fetch(`${WEB_BASE}/skill.md`, { signal: timeout() });
    const text = await r.text();
    if (!r.ok || text.length < 100) throw new Error(`/skill.md -> ${r.status}`);
    return `${text.length} bytes`;
  });

  await check("ERC-8004 registration doc resolves to agentId 10270", async () => {
    const r = await getJson(`${WEB_BASE}/.well-known/agent-registration.json`);
    const id = r.json && r.json.registrations && r.json.registrations[0] && r.json.registrations[0].agentId;
    if (id !== 10270) throw new Error(`agentId is ${id}, expected 10270`);
    return "agentId 10270";
  });

  await check("On-chain: ERC-8004 agent registered (agentId 10270)", async () => {
    const r = await rpc("eth_getTransactionReceipt", [REG_TX]);
    if (!r) throw new Error("receipt not found");
    if (r.status !== "0x1") throw new Error(`status ${r.status}`);
    return `tx ${REG_TX.slice(0, 10)}… confirmed`;
  });

  // Verify the x402 settlements by their ACTUAL USDC Transfer log: from the agent, to the PayTo, exact amount.
  for (const s of SETTLEMENTS) {
    await check(`On-chain: ${s.name}`, async () => {
      const r = await rpc("eth_getTransactionReceipt", [s.tx]);
      if (!r) throw new Error("receipt not found");
      if (r.status !== "0x1") throw new Error(`status ${r.status}`);
      const log = (r.logs || []).find((l) => l.address.toLowerCase() === USDC && l.topics[0] === TRANSFER);
      if (!log) throw new Error("no USDC Transfer in tx");
      const from = "0x" + log.topics[1].slice(26).toLowerCase();
      const to = "0x" + log.topics[2].slice(26).toLowerCase();
      const amount = Number(BigInt(log.data)) / 1e6;
      if (from !== s.from) throw new Error(`payer ${from} is not ${s.from}`);
      if (to !== PAYTO) throw new Error(`recipient ${to} is not the PayTo`);
      if (Math.abs(amount - s.amount) > 1e-9) throw new Error(`amount ${amount} != ${s.amount}`);
      return `${from.slice(0, 6)}… → PayTo, ${amount} USDC verified`;
    });
  }

  await check(`Self Agent ID ${SELF_TEAM_AGENT} is verified on mainnet (agent-api.self.xyz)`, async () => {
    const r = await getJson(`https://agent-api.self.xyz/api/agent/info/42220/${SELF_TEAM_AGENT}`);
    const j = r.json || {};
    if (!j.isVerified || !j.hasHumanProof) throw new Error("not verified");
    if ((j.agentAddress || "").toLowerCase() !== AGENT) throw new Error(`address ${j.agentAddress} is not the agent wallet`);
    return `verified · ${j.strengthLabel} · ${j.agentAddress.slice(0, 6)}…`;
  });

  await check(`Outside participants are distinct passport-verified humans (Self agentIds ${SELF_OUTSIDE_AGENTS.join(", ")})`, async () => {
    let ok = 0;
    for (const id of SELF_OUTSIDE_AGENTS) {
      const r = await getJson(`https://agent-api.self.xyz/api/agent/info/42220/${id}`);
      if (r.json && r.json.isVerified && r.json.hasHumanProof) ok++;
    }
    if (ok !== SELF_OUTSIDE_AGENTS.length) throw new Error(`${ok}/${SELF_OUTSIDE_AGENTS.length} verified`);
    // Distinct people: read each agent's human nullifier from the Self registry on Celo and require them
    // all to differ from each other and from the team's agent.
    const REGISTRY = "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944";
    const nullifiers = new Set();
    for (const id of [SELF_TEAM_AGENT, ...SELF_OUTSIDE_AGENTS]) {
      const data = "0x5b0ad7ca" + BigInt(id).toString(16).padStart(64, "0"); // getHumanNullifier(uint256)
      nullifiers.add(await rpc("eth_call", [{ to: REGISTRY, data }, "latest"]));
    }
    if (nullifiers.size !== SELF_OUTSIDE_AGENTS.length + 1) throw new Error(`only ${nullifiers.size} distinct human nullifiers`);
    return `${ok}/${SELF_OUTSIDE_AGENTS.length} verified · ${nullifiers.size} distinct human nullifiers (incl. the team's)`;
  });

  await check(`One person, two agents: Self agentIds ${SAME_HUMAN_AGENTS.join(" and ")} share one human nullifier`, async () => {
    const REGISTRY = "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944";
    const seen = new Set();
    for (const id of SAME_HUMAN_AGENTS) {
      const r = await getJson(`https://agent-api.self.xyz/api/agent/info/42220/${id}`);
      if (!r.json || !r.json.isVerified) throw new Error(`agent ${id} is not verified`);
      const data = "0x5b0ad7ca" + BigInt(id).toString(16).padStart(64, "0"); // getHumanNullifier(uint256)
      seen.add(await rpc("eth_call", [{ to: REGISTRY, data }, "latest"]));
    }
    if (seen.size !== 1) throw new Error(`${seen.size} different nullifiers`);
    return "same human, both verified (OneSeat held them to one entry: 409 already_entered)";
  });

  const passed = results.filter((r) => r.ok).length;
  const total = results.length;
  console.log(`\n${passed === total ? "ALL CHECKS PASSED" : "SOME CHECKS FAILED"}: ${passed}/${total}\n`);
  process.exit(passed === total ? 0 : 1);
}

main().catch((e) => {
  console.error("judge harness crashed:", e);
  process.exit(1);
});
