# Claims & evidence

Every claim OneSeat makes in its README, on its landing page, on the [live proof page](https://one1seat.vercel.app/#demo) and in its submission maps to something a reviewer can check: an on-chain transaction, a test, or the live backend. This file also states plainly **which activity is the team's own** so none of it is mistaken for independent outside usage.

Landing page: **https://one1seat.vercel.app** · Proof: **https://one1seat.vercel.app/#demo**

## What counts as what

OneSeat is live on **Celo mainnet** (chain `42220`). During the build the team has a limited number of real passport-verified Self identities, so **most activity recorded so far is the team exercising the system end-to-end**, not independent users. We label it rather than hide it: the leaders in this field are judged on verifiable, honestly-attributed evidence, not on inflated counts.

| | Address | Treat as |
| --- | --- | --- |
| Operator / agent wallet | `0x8270c894048426Bde44D902156aE5C0324AA7F4e` | **Team / test** — OneSeat's own agent and operator writes. Not an outside user. |
| x402 PayTo (seller) | `0x00d1E86040d88397F4eB187c38dC527F6659e486` | **Team** — where seat/entry fees are received. |
| Any seat or entry made from the team's verified Self identity during testing | — | **Team / test** — exercising the flow; not counted as outside demand. |
| A seat or entry from a wallet that is **not** listed above, backed by a **different** Self human nullifier | — | **Outside usage** — a genuinely independent person. |

The `/proof` page shows a short, redacted subject for each decision (a truncated agent wallet, or "unverified caller"), so a reviewer can see which rows are the team's agent (`0x8270…7F4e`) and which are not.

## Claim → evidence

| Claim | Evidence |
| --- | --- |
| **Identity gates access.** No valid Self Agent ID → `401` before any payment; verified-unpaid → `402`; verified+paid → served. | Backend test [`backend/test/proof.test.ts`](backend/test/proof.test.ts) asserts an unsigned `POST /api/join` returns `401` and is recorded as `turned_away`; the gate order lives in [`backend/src/api.ts`](backend/src/api.ts) + [`backend/src/self.ts`](backend/src/self.ts). Live: run the agent CLI unsigned (see [`examples/agent`](examples/agent)) and watch `/proof`. |
| **Every decision is recorded** (served / turned away / metered / refused). | `decisions` table + `GET /api/proof` ([`backend/src/db.ts`](backend/src/db.ts), [`backend/src/service.ts`](backend/src/service.ts)); shown live in the [open demo](https://one1seat.vercel.app/#demo). |
| **Real x402 on Celo — 0.10 USDC join, 0.02 USDC entry, gasless.** | Join [`0x4ee061c3…cf93ca62`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62); entry [`0x03009be3…f402945c`](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c). Both move USDC from the agent to the PayTo. |
| **ERC-8004 agent identity (agentId 10270).** | Registration tx [`0xd76dd71f…f23e9db3`](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3); doc at [`/agent.json`](https://one1seat.vercel.app/agent.json) and [`/.well-known/agent-registration.json`](https://one1seat.vercel.app/.well-known/agent-registration.json). |
| **One human, one seat** across every wallet and agent. | Keyed on the Self human nullifier in [`backend/src/db.ts`](backend/src/db.ts) (`seats` PK = nullifier) and re-checked on-chain by the contracts; tests in [`backend/test/db.test.ts`](backend/test/db.test.ts). |
| **ERC-8021 attribution** on counted writes. | Tag `celo_f5886810da35` via `@celo/attribution-tags` ([`backend/src/attribution.ts`](backend/src/attribution.ts)). |
| **Agent-discoverable.** | [`/skill.md`](https://one1seat.vercel.app/skill.md) + [`/.well-known/agent-registration.json`](https://one1seat.vercel.app/.well-known/agent-registration.json). |

Raw run logs and screenshots are kept out of git under `private/evidence/` (see `private/evidence/PROOF_RUN.md`).
