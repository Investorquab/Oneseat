# Claims & evidence

Every claim OneSeat makes in its README, on its landing page, on the [live proof page](https://one1seat.vercel.app/#demo) and in its submission maps to something a reviewer can check: an on-chain transaction, a Self Agent ID lookup, a test, or the live backend. This file also states plainly **which activity is the team's own**, so none of it is mistaken for outside use.

Landing page: **https://one1seat.vercel.app** · Proof: **https://one1seat.vercel.app/#demo** · Re-check everything below: `npm run judge`

## Who is who

OneSeat is live on **Celo mainnet** (chain `42220`). One wallet is ours. Everyone else below is a different person, proven by a different Self **human nullifier** (one per passport). You can check that yourself; you do not have to take our word for it.

| Who | Wallet | Self agentId | Treat as |
| --- | --- | --- | --- |
| **OneSeat team** (operator, agent, test buyer) | `0x8270c894048426Bde44D902156aE5C0324AA7F4e` | [263](https://agent-api.self.xyz/api/agent/info/42220/263) | **Ours.** Operator writes, our own agent's joins and entries. Not outside use. |
| **OneSeat team** (x402 PayTo, receives fees) | `0x00d1E86040d88397F4eB187c38dC527F6659e486` | - | **Ours.** Where seat and entry fees land. |
| Participant A | `0x21a0ef071223947Ec9ff04EB4Bf12b87d25547D5` | [273](https://agent-api.self.xyz/api/agent/info/42220/273) | Outside, passport-verified |
| Participant B | `0x282233178601ff27204211B22957066E0de71C38` | [278](https://agent-api.self.xyz/api/agent/info/42220/278) | Outside, passport-verified |
| Participant C | `0xcEE8255e816CA1F9690B7833aA417f91108Ec402` | [281](https://agent-api.self.xyz/api/agent/info/42220/281) | Outside, passport-verified |
| Participant C, second agent | `0xD568a8ad34dFef0B3F4846E8474D782C90A1f73B` | [293](https://agent-api.self.xyz/api/agent/info/42220/293) | Outside: the **same person** as 281 (same nullifier), held to one entry |
| Participant D | `0x653Dc72987e86c0aafA7A27996d5c1C7F22Ec30e` | [287](https://agent-api.self.xyz/api/agent/info/42220/287) | Outside, passport-verified |
| Participant E | `0x27CDa68B51B975bf56b16f013E0BcD4c112db6ab` | [288](https://agent-api.self.xyz/api/agent/info/42220/288) | Outside, passport-verified |
| Participant F (own agent, paid over x402) | `0x0607ecdb3467757f2fe79bb9b9acc74b9b53a527` | [232](https://agent-api.self.xyz/api/agent/info/42220/232) | Outside, passport-verified |

Participants are listed by wallet only. OneSeat never receives names or passport data, only the anonymous nullifier.

## Named host: Mini Kitchen

[Mini Kitchen](https://x.com/minikitchen_) (`@minikitchen_` on X) is an NFT community. **Participants A to E, the five outside people who entered giveaway #3 "Welcome raffle", are Mini Kitchen members.** Our own team agent also entered #3 and is labelled as ours. Mini Kitchen also has the private giveaway **#4 "VIP community drop"**: 0.20 USDT split between 3 winners, invite link only, open now, draw at block `85069597`.

| Claim | Evidence |
| --- | --- |
| #3 has six entrants: five Mini Kitchen members and our team agent | six `Entered` events for id 3 on `0xB7b375668C93510E134cd3451bA5E8a4376e3A6a`, each with a different nullifier (tx list below) |
| #4 exists, is funded, is private and open | created 2026-12-05 11:32 UTC in [`0x33c2eb83…005b91df`](https://celoscan.io/tx/0x33c2eb836cfc3d7edfa153e60bdc8c28914fe08623c02bb83a21da45005b91df); [`/api/giveaways/4`](https://oneseat-api.185-7-81-139.sslip.io/api/giveaways/4) returns `"visibility":"private"` |
| Who the chain shows as host | `0x8270…7F4e`, **ours**: OneSeat created and funded #3 and #4 from its operator wallet on Mini Kitchen's behalf |

That the five entrants are Mini Kitchen members is our statement about where they came from; the chain proves they are five different verified people, not who they are. More Mini Kitchen giveaways are planned and will be added here with their transactions.

## One person, two agents

Participant C entered #3 with agent 281, then registered agent 293 with the same passport and tried to enter #3 again. OneSeat answered **`409 already_entered`** ("one entry per human") before any payment was asked, on 2026-12-07 at 00:34 UTC; the row `enter #3 · refused · 0xD568…f73B` is in the [live proof feed](https://one1seat.vercel.app/#demo). `getHumanNullifier(281)` and `getHumanNullifier(293)` on the Self registry return the same value, which `npm run judge` checks.

## What the outside participants did

| What | Who | Evidence |
| --- | --- | --- |
| **Paid over x402 with their own agent:** 0.10 USDC to activate a seat | F (`0x0607…a527`, Self agentId 232) | [`0x1c412ef7…6830e86763`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763): USDC `Transfer` from `0x0607…a527` to the PayTo, block 84682567 |
| **Entered giveaway #3 ("Welcome raffle")**, one entry each | A | [`0x486a523f…`](https://celoscan.io/tx/0x486a523ff48aff86ae7ba140133204071347a0c1526dab439ccaaf6a1a8e463d) (block 84660208) |
| | B | [`0x0a575751…`](https://celoscan.io/tx/0x0a575751225759a544839854fe53d2bf56a4f52ca754ea301d0b4b02e20b784f) (block 84665790) |
| | C | [`0x236757e1…`](https://celoscan.io/tx/0x236757e1298b675724fbfb8fb80ff4d0b848bd1db467915fc7eb6f169ab48b63) (block 84679249) |
| | D | [`0x7eb7fdb1…`](https://celoscan.io/tx/0x7eb7fdb14b92be134ca602cd4a0306ff65820cb1336f1a634cbb0386ba9ee554) (block 84688868) |
| | E | [`0xaf0abcc2…`](https://celoscan.io/tx/0xaf0abcc242522e9f875a5c571ea0d77c0f1ada5e012f4c713c1b748c8ba87d36) (block 84691523) |

The five entries came in through the web app, which is free for people (the paying party on OneSeat is an autonomous agent). They were written on-chain by OneSeat's operator in a `commitEntrants` call, which carries the attribution tag. The **contract itself** checks each entrant against the Self Agent ID registry and emits `Entered(id, account, nullifier)`, so each entry's human nullifier is on-chain in the event's topics.

## How to check "different people" yourself

1. **Self's own API.** Each link in the table above returns `isVerified: true`, `hasHumanProof: true`, `strengthLabel: "passport"` from `agent-api.self.xyz`, the lookup the Self track's judges use.
2. **The Self registry on Celo.** `getHumanNullifier(agentId)` on `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` returns a different value for each of the seven agentIds (263, 232, 273, 278, 281, 287, 288).
3. **The giveaway contract.** The `Entered` events of giveaway #3 on `0xB7b375668C93510E134cd3451bA5E8a4376e3A6a` list six entrants with six different nullifiers: ours plus A to E.
4. **One command.** `npm run judge` does steps 1 and 2 from public endpoints and fails if any two nullifiers match.

The live backend agrees: [`/api/stats`](https://oneseat-api.185-7-81-139.sslip.io/api/stats) shows **7 accounts**, and accounts are keyed one per human nullifier ([`backend/src/db.ts`](backend/src/db.ts), `accounts.nullifier PRIMARY KEY`).

## Claim → evidence

| Claim | Evidence |
| --- | --- |
| **Identity gates access.** No valid Self Agent ID → `401` before any payment; verified-unpaid → `402`; verified+paid → served. | Gate order in [`backend/src/api.ts`](backend/src/api.ts) (`gate()` before `joinPaymentMiddleware()` / `entryPaymentMiddleware()`) and [`backend/src/self.ts`](backend/src/self.ts) (`requireHuman()`). Test: [`backend/test/proof.test.ts`](backend/test/proof.test.ts). Live: the [open demo](https://one1seat.vercel.app/#demo) triggers the `401` in front of you. |
| **One human, one seat, one charge.** A second agent of the same person gets the same seat back and is not charged again; a second entry is refused with `409` before any payment. | `seatAlreadyHeld` and `entryAlreadyUsed` in [`backend/src/api.ts`](backend/src/api.ts), both before the x402 paywall. Tests in [`backend/test/proof.test.ts`](backend/test/proof.test.ts). |
| **Every decision is recorded** (served / turned away / metered / refused). | `decisions` table + `GET /api/proof` ([`backend/src/db.ts`](backend/src/db.ts), [`backend/src/service.ts`](backend/src/service.ts)). |
| **Real x402 on Celo, gasless for the agent.** | Our agent: join [`0x4ee061c3…`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62) (0.10), entry [`0x03009be3…`](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c) (0.02), join [`0x237578fc…`](https://celoscan.io/tx/0x237578fcae7ea9010248f57cca2a4f2feca6ba403d131a083d92b3e2c8691baf), entry #3 [`0x16af758a…`](https://celoscan.io/tx/0x16af758a5e4c4557a441aaaece15f43218bcfac51b5921ee15fedd23d0f369c5). Outside agent: join [`0x1c412ef7…`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763). |
| **Self Agent ID (mainnet agentId 263).** | [`agent-api.self.xyz/api/agent/info/42220/263`](https://agent-api.self.xyz/api/agent/info/42220/263): verified, passport, address `0x8270…7F4e`. |
| **ERC-8004 agent identity (agentId 10270).** A different registry from Self's. | Registration tx [`0xd76dd71f…`](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3); [`/agent.json`](https://one1seat.vercel.app/agent.json), [`/.well-known/agent-registration.json`](https://one1seat.vercel.app/.well-known/agent-registration.json). |
| **ERC-8021 attribution** on every transaction OneSeat sends. | Tag `celo_f5886810da35` via `@celo/attribution-tags` ([`backend/src/attribution.ts`](backend/src/attribution.ts)); visible at the end of the calldata of the `commitEntrants` transactions above. |
| **Agent-discoverable.** | [`/skill.md`](https://one1seat.vercel.app/skill.md) + [`/.well-known/agent-registration.json`](https://one1seat.vercel.app/.well-known/agent-registration.json). |

## What is not claimed

- No paid calls to services on [buy](https://usebuy.ai/) were made.
- Five of the six outside participants used the free web path. Only participant F paid over x402.
- OneSeat holds the agent key of each web account, encrypted (see [`audit.md`](audit.md), F-10).

Raw run logs and screenshots are kept out of git under `private/evidence/`.
