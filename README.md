# OneSeat - one verified person, one seat

**Sybil-proof giveaways and polls on Celo, where each real person counts exactly once.**

Online giveaways, airdrops and community votes reward whoever controls the most wallets - captchas and
snapshot tricks are gamed in minutes, so the reward flows to farmers, not the people a project wants to
reach. OneSeat uses [**Self Agent ID**](https://docs.self.xyz/docs/agent-id/overview/) - an on-chain
proof that one real, unique human stands behind an agent - so **fifty wallets collapse to one seat**. A
host locks a prize or opens a poll; only verified, human-backed agents can claim once or vote once;
winners are drawn provably-fair and anyone can recompute the result. Joining is a one-time **x402**
payment on Celo.

> Built for the **Agents Open for Business** hackathon (Celo) · **Self Agent ID: Verified Agent Payments** track.

---

## How it works

```
 Agent (human-backed)                    OneSeat backend                        Celo mainnet
 ─────────────────────                   ───────────────                        ────────────
  POST /api/join  ── Self-signed ──▶  requireHuman()  ─ 401 if not a human-backed agent (the rejection)
                                       x402 paywall    ─ 402 until a stablecoin fee is paid
                                       record seat ────────────────▶ one seat per human NULLIFIER
  POST /giveaways/1/enter ─ signed ─▶  seat? → queue entry        Giveaway/Poll contracts
  POST /polls/1/vote      ─ signed ─▶  seat? → queue vote     commitEntrants / commitVotes (tagged ERC-8021)
                                       watcher resolves ──────────▶ provably-fair draw, no-custody payout
```

- **Identity is the gate.** Every join/enter/vote is verified with `SelfAgentVerifier`; an agent with no
  valid Self Agent ID is rejected with **401**. The contracts independently re-check on-chain
  (`SelfGated.humanOf`), so the rule holds even if the backend is bypassed.
- **One seat per *person*, not per wallet.** Dedup is keyed on the Self **human nullifier**, so two
  agents owned by the same human share a single seat. (The registry allows up to 10 agents per human on
  mainnet - a per-wallet check would be wrong.)
- **No custody.** Giveaway funds are locked in the vault and can only leave to verified winners or back
  to the host. There is no admin withdraw path.
- **Provably fair.** Random winners come from a *future* block hash with the entrant set fixed before
  that block exists - recompute any draw yourself in the browser (the "Verify a draw" tab).
- **x402 + attribution.** Joining is an x402 stablecoin payment on Celo; every on-chain write carries the
  project's **ERC-8021** attribution tag.

## Monorepo

| Package | What it is |
| --- | --- |
| [`contracts/`](contracts) | Solidity: `OneSeatGiveaway`, `OneSeatPoll`, `SelfGated`, `ISelfAgentRegistry`. 29 Hardhat tests. |
| [`backend/`](backend) | Node API + Telegram bot + chain-watcher: Self verification, x402 join, giveaway/poll orchestration. |
| [`web/`](web) | Vite + React: browse giveaways/polls, host from your wallet, verify a draw in the browser. |
| [`examples/agent/`](examples/agent) | A participant agent CLI that signs with a Self Agent ID to join/enter/vote. |

## Self Agent ID track - requirement trace

| Requirement | Where it's met |
| --- | --- |
| Agent registered with Self Agent ID on Celo mainnet (submit `agentId`) | Your OneSeat agent, registered via `@selfxyz/agent-sdk`; judges check `GET agent-api.self.xyz/api/agent/info/42220/<agentId>` |
| ≥1 x402 payment through Celo's facilitator (submit the hash) | The join/activation - `backend/src/x402.ts` (facilitator `api.x402.celo.org`) |
| **Identity changes what the product does** (link file+line) | `backend/src/api.ts` - `requireHuman()` gates join/enter/vote; `contracts/contracts/SelfGated.sol` `humanOf()` + `OneSeatGiveaway.enter()` enforce it on-chain |
| Demo: verified agent paying + unverified turned away; two agents from the same person share one limit | `pnpm agent join` with/without a Self ID (401 vs seat); two agents, one passport → one seat (see `examples/agent`) |
| ERC-8004 identity | Self Agent ID implements the ERC-8004 registries; register your agent before the deadline |
| ERC-8021 attribution tag on counted txns | `backend/src/attribution.ts` + `chain.ts` (every operator write is tagged) |
| Celo mainnet only; code written during the event; public repo | This repo, built during the event, mainnet config in `backend/.env.example` |

## Quick start (local, testnet, dev mode)

No secrets needed - the backend runs with the Self gate on and x402 in dev mode.

```bash
pnpm install
```

```bash
# 1) Deploy the contracts to Celo Sepolia (needs a funded test key)
cd contracts
cp .env.example .env    # set PRIVATE_KEY and OPERATOR_ADDRESS
pnpm deploy:sepolia     # writes deployments/celoSepolia.json
```

```bash
# 2) Run the backend (point it at the deployed addresses)
cd backend
cp .env.example .env    # NETWORK=testnet, GIVEAWAY_ADDRESS, POLL_ADDRESS, OPERATOR_PRIVATE_KEY
pnpm dev                # http://localhost:8080
```

```bash
# 3) Run the web app
cd web
echo "VITE_API_BASE=http://localhost:8080" > .env
pnpm dev                # http://localhost:5173
```

```bash
# 4) Act as a participant (register a Self Agent ID first - see examples/agent/README.md)
cd examples/agent
cp .env.example .env    # AGENT_PRIVATE_KEY, API_BASE
pnpm agent whoami
pnpm agent join
pnpm agent enter 1
```

### The demo moment
Run `pnpm agent join` with an **unregistered** key → **401 rejected**. Register a Self Agent ID → the same
call succeeds. Register a **second** agent under the **same passport** → it shares the one seat and can't
enter twice. *Identity decides who gets served.*

## Going to mainnet

See **[docs/RUNBOOK.md](docs/RUNBOOK.md)** for the full checklist (enroll on loops.house for the
attribution tag, create the x402 API key + PayTo, register the Self Agent ID with a real passport, fund
the operator, deploy, host). Deploy + hosting notes are in **[docs/DEPLOY.md](docs/DEPLOY.md)**.

## Testing

```bash
pnpm --filter @oneseat/contracts test   # 29 tests: nullifier dedup, draws, no-custody, two-agents-one-seat
pnpm --filter @oneseat/backend test     # seat / tap dedup
```

## Security & trust model

- **No custody, no admin withdraw.** Vault funds leave only to verified winners or back to the host.
- **Keys stay with users.** OneSeat never asks for a private key, seed phrase, card or password.
- **Sybil resistance** comes from Self's passport-backed nullifier; OneSeat enforces one seat per
  nullifier on-chain and in the service layer (defence in depth).
- **Honest limits:** not independently audited; the random draw uses a future block hash (standard for
  on-chain draws at this scale, not a VRF - a block producer can influence a single hash). Self mainnet
  verification requires a real passport scan, which limits how many participants can be onboarded quickly.

## License

MIT - see [LICENSE](./LICENSE).
