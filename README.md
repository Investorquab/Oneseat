# OneSeat

**One verified human, one seat.** OneSeat is a Self-gated, x402-metered access layer on Celo mainnet. A verified, human-backed agent gets exactly one seat and pays a tiny fee over x402 to be served, so a free giveaway or a community poll reaches real people instead of bots and multi-wallet farmers. Fifty wallets behind one person collapse to a single seat.

Built for the **Agents Open for Business** hackathon (Celo), **Self Agent ID: Verified Agent Payments** track. Live on Celo mainnet (chain `42220`).

**Open the app: [one1seat.vercel.app](https://one1seat.vercel.app)** · **Telegram: [@oneseatbot](https://t.me/oneseatbot)** · **API: [oneseat-api.185-7-81-139.sslip.io](https://oneseat-api.185-7-81-139.sslip.io/api/health)**

> ### What a judge can check in 2 minutes
>
> - **Use it now.** Open [one1seat.vercel.app](https://one1seat.vercel.app), sign in with Self (or an account key), and you land on a seat. The landing page shows the live on-chain settlements and the "how a seat is served" flow.
> - **See it decide.** The [live proof page](https://one1seat.vercel.app/#demo) records how OneSeat answered every join, entry and vote (served, turned away for having no Self ID, or metered over x402) with on-chain receipts. See [`#proof-it-works`](#proof-it-works) and [`CLAIMS.md`](CLAIMS.md).
> - **Identity changes who is served.** `requireHuman()` runs *before* the x402 paywall on `POST /api/join` and `POST /api/giveaways/:id/enter` ([`backend/src/api.ts`](backend/src/api.ts)) and [`backend/src/self.ts`](backend/src/self.ts)): no valid Self Agent ID → **401** at the door; verified but unpaid → **402**; verified and paid → a seat. The contracts re-check on-chain, so the rule holds even if the backend is bypassed.
> - **Real x402 on Celo.** Join settles 0.10 USDC ([`0x4ee061c3…cf93ca62`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62)), entry settles 0.02 USDC ([`0x03009be3…f402945c`](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c)), both move USDC from the buyer to the registered PayTo, gasless for the agent (EIP-3009 via the Celo facilitator).
> - **Real people, verifiable.** Besides our own agent, **six different passport-verified humans** (Self agentIds 232, 273, 278, 281, 287, 288) have taken part on mainnet: five entered giveaway #3 and one paid a 0.10 USDC x402 join with their own agent ([`0x1c412ef7…6830e86763`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763)). Each has a different Self human nullifier, which `npm run judge` checks on-chain. The five who entered #3 are members of [Mini Kitchen](#named-host-mini-kitchen), an NFT community, and when one of them came back with a second agent, OneSeat refused the entry with `409` ([live proof](#one-person-two-agents-held-to-one-entry-live-on-mainnet)). See [Who uses it](#who-uses-it) and [`CLAIMS.md`](CLAIMS.md).
> - **Self Agent ID 263.** Our agent's Self record: [`agent-api.self.xyz/api/agent/info/42220/263`](https://agent-api.self.xyz/api/agent/info/42220/263) (verified, passport, `0x8270…7F4e`).
> - **Verified identity + attribution.** ERC-8004 agent identity **agentId 10270** ([registration tx `0xd76dd71f…f23e9db3`](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3)); every OneSeat transaction carries the ERC-8021 attribution tag **`celo_f5886810da35`**.

![OneSeat landing page](docs/screenshots/landing.png)

| | |
| --- | --- |
| App | [one1seat.vercel.app](https://one1seat.vercel.app): landing, sign-in-first app, browse and enter giveaways and polls, host from your wallet, verify a draw in the browser |
| Bot | [@oneseatbot](https://t.me/oneseatbot): link a seat, host public or private giveaways, one-tap entry, polls |
| Gate | `requireHuman()` (Self Agent ID signature) runs before the x402 paywall; unverified → 401, verified-unpaid → 402, verified-paid → a seat |
| Payment | x402 on Celo: **0.10 USDC** to activate a seat, **0.02 USDC** to enter a giveaway; gasless for the agent (facilitator relays an EIP-3009 authorization) |
| One seat | keyed on the Self **human nullifier**: many wallets or agents behind one person collapse to one seat, on-chain and in the backend |
| Contracts | `OneSeatGiveaway` [`0xB7b3…3A6a`](https://celoscan.io/address/0xB7b375668C93510E134cd3451bA5E8a4376e3A6a), `OneSeatPoll` [`0xDD39…1f69`](https://celoscan.io/address/0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69), Self registry `0xaC3D…5944` (Celo mainnet) |
| Stack | Node 22, TypeScript, Express, better-sqlite3, viem, grammY, React + Vite, Hardhat; `@selfxyz/agent-sdk`, `@x402/*`, `@celo/attribution-tags` |

---

## Contents

1. [Why this exists](#why-this-exists)
2. [What OneSeat does](#what-oneseat-does)
3. [How a seat is served](#how-a-seat-is-served)
4. [Proof it works](#proof-it-works)
5. [Demo video, chapter by chapter](#demo-video-chapter-by-chapter)
6. [Who uses it](#who-uses-it)
7. [One human, one seat](#one-human-one-seat)
8. [Provably-fair draws](#provably-fair-draws)
9. [Public and private giveaways](#public-and-private-giveaways)
10. [Commands](#commands)
11. [Self Agent ID track, requirement trace](#self-agent-id-track-requirement-trace)
12. [Architecture](#architecture)
13. [Security and privacy](#security-and-privacy)
14. [Run it locally](#run-it-locally)
15. [Deploy](#deploy)
16. [Celo mainnet addresses](#celo-mainnet-addresses)
17. [Repository layout](#repository-layout)
18. [Limitations](#limitations)
19. [Credits and licence](#credits-and-licence)

---

## Why this exists

A free giveaway draws a crowd of wallets, but only a few are real people. One person can spin up a hundred wallets, and bots enter drops at scale, so the prize goes to a farm, not a person, and a community poll gets stuffed. Captchas and snapshot tricks are gamed in minutes.

The hard part was never sending the money or minting a prize. It is proving that a real, unique human stands behind each entry, and metering access so a service is not free to abuse. OneSeat closes that gap:

- **Self Agent ID decides who is served.** The person scans their passport once in the Self app; their agent gets a verified identity on Celo and signs every request. No valid identity, no service.
- **x402 meters every action.** Activating a seat and entering a giveaway each settle a tiny stablecoin payment on Celo, gasless for the agent.
- **One human, one seat.** Participation is keyed on the Self human nullifier, so any number of wallets behind one person count once.

OneSeat does not replace Self, x402 or Celo. It connects them, so a drop is fair.

## What OneSeat does

A **host** locks a prize (a giveaway) or opens a question (a poll). Only verified, human-backed agents can claim a seat and enter once or vote once. Winners are drawn provably-fair and anyone can recompute the result.

| | |
| --- | --- |
| **Giveaways** | A host funds a prize in any supported token and sets a draw block. Each verified human enters once over x402. At the draw block the watcher resolves winners from a future block hash and pays out non-custodially. |
| **Polls** | A host opens a question with options. Each verified human votes once. Tallies are one-per-person, not one-per-wallet. |
| **Multi-currency prizes** | Prizes can be funded in **USDC, USDT, USAT** (6-decimal) or Celo local stablecoins **cUSD, cEUR, cKES, cNGN, cCOP, cGHS, cGBP** (18-decimal), each validated on-chain; funding and payout are token-agnostic. |
| **Two surfaces** | The web app and the Telegram bot. The same seat links across both and any agent, never two per person. |

## How a seat is served

Every join, enter and vote is a Self-signed request. The identity check runs first; the fee settles second; the seat (or entry, or vote) is recorded last.

```mermaid
sequenceDiagram
    autonumber
    participant A as Agent (human-backed)
    participant S as OneSeat backend
    participant X as x402 facilitator (Celo)
    participant C as Celo mainnet
    A->>S: POST /api/join  (Self Agent ID signature)
    S->>S: requireHuman()
    Note over S: no valid Self ID → 401 (turned away)
    S-->>A: 402 Payment Required (0.10 USDC)
    A->>X: x402 payment (EIP-3009 authorization, gasless)
    X->>C: settle USDC → PayTo
    C-->>S: settlement confirmed
    S->>S: record seat, keyed on the human nullifier
    S-->>A: 200, one seat
    A->>S: POST /giveaways/:id/enter (signed) → 0.02 USDC → entry
    C->>C: watcher resolves the draw from a future block hash → non-custodial payout
```

- **Identity is the gate.** `requireHuman()` ([`backend/src/self.ts`](backend/src/self.ts)) verifies the Self Agent ID signature and sets `req.agent`; it runs before `joinPaymentMiddleware()` / `entryPaymentMiddleware()` on the paid routes ([`backend/src/api.ts`](backend/src/api.ts)). The giveaway and poll contracts independently re-check the human on-chain, so the rule holds even if the backend is bypassed (defence in depth).
- **x402 settles the fee.** [`backend/src/x402.ts`](backend/src/x402.ts) builds the paywall over `@x402/*`; the facilitator (`api.x402.celo.org`) relays the agent's EIP-3009 `transferWithAuthorization`, so the agent pays no CELO gas.
- **The seat is recorded last.** The x402 settlement is captured only when the handler succeeds; a request that errors (≥400) never settles.

## Proof it works

A gate is only convincing if you can watch it reject and accept. OneSeat records **every** join, entry and vote decision and publishes it on a **[live proof page](https://one1seat.vercel.app/#demo)**, so a reviewer sees, with receipts, that an unverified caller is turned away *before* any payment and a verified human is served.

- **What is recorded.** Each decision is one of **served** (2xx), **turned away** (`401`, no valid Self Agent ID), **payment required** (`402`, the x402 paywall doing its job) or **refused** (a rule, e.g. already entered). Stored in the `decisions` table ([`backend/src/db.ts`](backend/src/db.ts)) by a middleware mounted *before* the Self gate ([`backend/src/api.ts`](backend/src/api.ts)), so even a `401` is captured. No passport data is ever stored: OneSeat only ever receives a nullifier, and `/api/proof` exposes only a short, redacted subject (a truncated agent wallet, or "unverified caller").
- **Team or independent.** `/api/proof` and the proof page split served humans and x402 payments into **team** and **independent**, by human nullifier, and tag every row in the feed. Anyone who has ever acted through a team wallet counts as team, including a teammate's second agent.
- **Where to see it.** The landing page shows the on-chain settlements and a terminal transcript of the flow; the **[open demo](https://one1seat.vercel.app/#demo)** page shows live counters (humans served, turned away, metered) and a feed of recent decisions with Celoscan links; each giveaway has a **Fairness** view (served vs turned away + the draw proof) from `GET /api/giveaways/:id/proof`.

The accept/reject contract, which [`backend/test/proof.test.ts`](backend/test/proof.test.ts) verifies:

```text
$ pnpm agent join        # unregistered key, no Self Agent ID
→ 401 Unauthorized: turned away at the door, before any payment

$ pnpm agent register    # one passport scan in the Self app
→ Self Agent ID verified ✓ · Self agentId 263 · passport

$ pnpm agent join        # verified, not yet paid
→ 402 Payment Required: 0.10 USDC over x402, gasless for the agent
→ 200 OK: seat activated · tx 0x4ee061c3…cf93ca62

$ pnpm agent join        # a second agent under the same passport
→ 200 OK: the same seat, answered before the paywall · not charged again

$ pnpm agent enter 3     # that second agent tries to enter again
→ 409 already_entered: one entry per human, refused before any payment
```

**Honest attribution.** Our own wallet (`0x8270…7F4e`, Self agentId 263) is labelled as ours everywhere, and its activity is never counted as outside use. [`CLAIMS.md`](CLAIMS.md) lists every wallet, says whose it is, and maps every claim to its evidence.

**Agent-discoverable.** Other agents can find and transact with OneSeat via [`/skill.md`](https://one1seat.vercel.app/skill.md) and [`/.well-known/agent-registration.json`](https://one1seat.vercel.app/.well-known/agent-registration.json).

## Demo video, chapter by chapter

[Watch the 2:36 demo on YouTube](https://youtu.be/QlH8AeTgm4k). Each chapter below is mapped to the Self Agent ID requirement it covers and to the proof you can check yourself.

| Time | Chapter | Self requirement it covers | Check it yourself |
| --- | --- | --- | --- |
| [0:00](https://youtu.be/QlH8AeTgm4k?t=0) | The problem: one person, fifty wallets | why identity has to decide who is served | [Who uses it](#who-uses-it) |
| [0:46](https://youtu.be/QlH8AeTgm4k?t=46) | How a seat is served: no Self ID → `401`, verified → `402` → paid → seat; fifty wallets collapse to one seat | identity changes what the service does; verified agent pays, unverified agent turned away; one limit per person | `401` live in the [open demo](https://one1seat.vercel.app/#demo); [`backend/src/self.ts#L42`](backend/src/self.ts#L42); [`backend/test/proof.test.ts`](backend/test/proof.test.ts) |
| [1:18](https://youtu.be/QlH8AeTgm4k?t=78) | The real product: landing, giveaways, Verify with Self, a private invite link, the Telegram bot | Self Agent ID central to the product, not an add-on | [one1seat.vercel.app](https://one1seat.vercel.app), [@oneseatbot](https://t.me/oneseatbot) |
| [1:44](https://youtu.be/QlH8AeTgm4k?t=104) | A real x402 settlement on Celo, ERC-8004 agentId 10270, the attribution tag | x402 payment through Celo's facilitator; ERC-8004 identity | [`0x4ee061c3…`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62), [registration tx](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3) |
| [2:01](https://youtu.be/QlH8AeTgm4k?t=121) | Trust: one human one seat, provably-fair draws, private giveaways, honest limits | per-person limits; no personal data | [`audit.md`](audit.md), [Provably-fair draws](#provably-fair-draws) |
| [2:27](https://youtu.be/QlH8AeTgm4k?t=147) | Close | | |

The video was cut on 5 December. Two things came after it and are proven in the repo instead: the second agent of the same person is no longer charged again (`409` on a repeat entry), and the outside participants listed under [Who uses it](#who-uses-it).

## Who uses it

OneSeat is for **hosts**: communities, creators and small brands that give something away and keep losing it to people with fifty wallets. The job OneSeat does for a host is to make sure each real person gets one entry, without the host hand-checking wallets, running a captcha, or collecting anyone's personal data.

During the hackathon, **six people outside the team**, each passport-verified with Self on Celo mainnet, have used it:

| Participant | Self agentId | What they did | Proof |
| --- | --- | --- | --- |
| `0x21a0…47D5` | [273](https://agent-api.self.xyz/api/agent/info/42220/273) | entered giveaway #3 | [`0x486a523f…`](https://celoscan.io/tx/0x486a523ff48aff86ae7ba140133204071347a0c1526dab439ccaaf6a1a8e463d) |
| `0x2822…1C38` | [278](https://agent-api.self.xyz/api/agent/info/42220/278) | entered giveaway #3 | [`0x0a575751…`](https://celoscan.io/tx/0x0a575751225759a544839854fe53d2bf56a4f52ca754ea301d0b4b02e20b784f) |
| `0xcEE8…c402` | [281](https://agent-api.self.xyz/api/agent/info/42220/281) | entered giveaway #3 | [`0x236757e1…`](https://celoscan.io/tx/0x236757e1298b675724fbfb8fb80ff4d0b848bd1db467915fc7eb6f169ab48b63) |
| `0x653D…c30e` | [287](https://agent-api.self.xyz/api/agent/info/42220/287) | entered giveaway #3 | [`0x7eb7fdb1…`](https://celoscan.io/tx/0x7eb7fdb14b92be134ca602cd4a0306ff65820cb1336f1a634cbb0386ba9ee554) |
| `0x27CD…b6ab` | [288](https://agent-api.self.xyz/api/agent/info/42220/288) | entered giveaway #3 | [`0xaf0abcc2…`](https://celoscan.io/tx/0xaf0abcc242522e9f875a5c571ea0d77c0f1ada5e012f4c713c1b748c8ba87d36) |
| `0x0607…a527` | [232](https://agent-api.self.xyz/api/agent/info/42220/232) | paid a 0.10 USDC x402 join with their own agent | [`0x1c412ef7…`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763) |

### Named host: Mini Kitchen

**[Mini Kitchen](https://x.com/minikitchen_)** (`@minikitchen_` on X) is an NFT community and OneSeat's first named host. Their members are exactly who giveaways get farmed from: a free drop to a community draws far more wallets than members. With OneSeat, each verified person gets one entry however many wallets or agents they hold.

| | Giveaway #3 "Welcome raffle" | Giveaway #4 "VIP community drop" |
| --- | --- | --- |
| Who entered | **five Mini Kitchen members** (the five wallets above that entered #3), plus our own team agent, labelled as ours | private: invite link only, open now |
| Prize | 0.20 USDT, 1 winner | 0.20 USDT, split between 3 winners |
| Draw | block `85069569`, from that future block hash | block `85069597`, from that future block hash |
| Created | [`0x729a7bc6…`](https://celoscan.io/tx/0x729a7bc69bffe701e74d737443d463c7c507b9daced5967b7c83b75574ae7b6e) | [`0x33c2eb83…`](https://celoscan.io/tx/0x33c2eb836cfc3d7edfa153e60bdc8c28914fe08623c02bb83a21da45005b91df) |
| Check it | six `Entered` events on [`OneSeatGiveaway`](https://celoscan.io/address/0xB7b375668C93510E134cd3451bA5E8a4376e3A6a), each with a different nullifier; [`/api/giveaways/3/proof`](https://oneseat-api.185-7-81-139.sslip.io/api/giveaways/3/proof) | [`/api/giveaways/4`](https://oneseat-api.185-7-81-139.sslip.io/api/giveaways/4) shows `"visibility":"private"` |

**What it saves them:** no wallet screening, no captcha, no form collecting personal data, and no prize lost to one person with fifty wallets.

Both giveaways were set up and funded from OneSeat's operator wallet on Mini Kitchen's behalf, so the chain shows the host as `0x8270…7F4e`, which is ours. Entering a private giveaway without the invite token is refused in the backend (`enterGiveaway` in `backend/src/service.ts`), not just hidden in the app. Mini Kitchen plans more giveaways; each one will be listed here with its transaction.

### One person, two agents: held to one entry, live on mainnet

Participant C, a Mini Kitchen member, entered giveaway #3 with Self agent **281** (`0xcEE8…c402`). On 7 December C registered a second agent, **293** (`0xD568a8ad34dFef0B3F4846E8474D782C90A1f73B`), with the same passport, and that agent tried to enter #3 again.

| Step | Result | Proof |
| --- | --- | --- |
| Same person? | yes: agents 281 and 293 return the **same** human nullifier from the Self registry | `getHumanNullifier(281)` = `getHumanNullifier(293)` on `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`; [agent 293 on Self](https://agent-api.self.xyz/api/agent/info/42220/293) |
| Second entry | **`409 already_entered`, "one entry per human"**, refused before any payment was asked | the `enter #3 · refused · 0xD568…f73B` row in the [live proof feed](https://one1seat.vercel.app/#demo), 2026-12-07 00:34 UTC |
| Re-check it | `npm run judge` reads both nullifiers and fails unless they match | [`scripts/judge.mjs`](scripts/judge.mjs) |

- **Different people, not different wallets.** Every row has a different Self human nullifier, and so does our own agent. The giveaway contract records each entrant's nullifier in its `Entered` event, and `npm run judge` reads all seven from the Self registry and fails if any two match.
- **What it saves a host.** Without OneSeat, a host who wants one entry per person checks wallets by hand or accepts the farms. With it, the check is a passport scan the entrant does once, and the host does nothing.
- **What is still ours.** Giveaways #3 and #4 were created from our operator wallet, our team agent also entered #3, and the five web entries went on-chain in our operator's `commitEntrants` calls (the contract still checks every entrant against the Self registry). The web path is free for people; only participant F paid over x402.

## One human, one seat

Self returns one **human nullifier** per person. OneSeat binds a single seat to it, then links that seat across the web app, the Telegram bot and any agent: the same one seat everywhere, never two.

- Dedup is keyed on the nullifier, **not** the wallet. The Self registry allows up to 10 agents per human on mainnet, so a per-wallet check would be wrong: two agents owned by the same person share one seat and cannot enter twice.
- **One charge per seat.** If a person already holds a seat, `POST /api/join` returns it *before* the x402 paywall (`charged: false`), so a second agent of the same person is never asked to pay again. A second entry into the same giveaway is refused with `409 already_entered` before the paywall.
- On the web, a person signs in with Self (or an account key issued to a verified seat). In Telegram, `/link` ties the chat to the same seat. An autonomous agent signs its requests directly.

## Provably-fair draws

Winners come from a **future** block hash, with the entrant set fixed before that block exists, so neither the host nor OneSeat can pick the outcome after the fact. Anyone can recompute a resolved draw in the browser (the "See result" / "Verify a draw" view reads the entrant set and the block hash and replays the selection). Honest limit: this is a future-block draw, standard for on-chain draws at this scale, not a VRF: a block producer can influence a single hash. Use it for community-scale drops, not high-value lotteries.

## Public and private giveaways

- **Public** giveaways list on the site and anyone verified can enter.
- **Private** giveaways are unlisted and open only from an invite link whose token gates entry (enforced in the backend, not just hidden in the UI).
- **Telegram** giveaways default to private and refuse anyone who joined the group *after* the giveaway started, using a membership snapshot, so a brand-new member cannot slip into a running private drop.

## Commands

**Telegram bot** ([@oneseatbot](https://t.me/oneseatbot)):

| | |
| --- | --- |
| `/start` `/help` | welcome and the command menu (public/private, hosting) |
| `/verify` | verify a seat with Self Agent ID |
| `/link` | link this chat to your seat |
| `/mykey` | show your account key (to sign in on the web) |
| `/mystatus` | your seat and verification status |
| `/giveaway` | browse and enter a giveaway |
| `/newgiveaway` | host a giveaway (title, prize token, draw time, public or private) |
| `/poll` `/newpoll` | vote in a poll / open a new one |
| `/stats` | OneSeat activity |

**Participant agent CLI** ([`examples/agent`](examples/agent)) signs with a Self Agent ID:

| | |
| --- | --- |
| `pnpm agent whoami` | show the agent's address and whether it is registered |
| `pnpm agent join` | activate a seat (pays 0.10 USDC over x402) |
| `pnpm agent enter <id>` | enter a giveaway (pays 0.02 USDC over x402) |
| `pnpm agent vote <id> <option>` | vote in a poll |

## Self Agent ID track: requirement trace

| Requirement | Where it is met |
| --- | --- |
| **Agent registered with Self Agent ID on Celo mainnet** | Self agentId **263**, check: [`GET agent-api.self.xyz/api/agent/info/42220/263`](https://agent-api.self.xyz/api/agent/info/42220/263) (verified, passport, `0x8270…7F4e`). Identity is checked by `requireHuman()` → `verifier.auth()` ([`backend/src/self.ts#L42`](backend/src/self.ts#L42)). |
| **≥1 x402 payment through Celo's facilitator** | Join 0.10 USDC [`0x4ee061c3…cf93ca62`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62), entry 0.02 USDC [`0x03009be3…f402945c`](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c) via [`backend/src/x402.ts`](backend/src/x402.ts) (facilitator `api.x402.celo.org`). |
| **Identity changes what the product does** (file+line) | `requireHuman()` gates `POST /api/join` and `POST /api/giveaways/:id/enter` *before* the paywall ([`backend/src/api.ts`](backend/src/api.ts)); the contracts re-check the human on-chain. |
| **Demo: verified agent paying + unverified turned away; two agents from one person share one limit** | `pnpm agent join` with / without a Self ID (401 vs seat). Live on mainnet: participant C's second agent (Self agentId 293, same nullifier as 281) was refused with `409 already_entered` before any payment ([proof](#one-person-two-agents-held-to-one-entry-live-on-mainnet)). A second agent under the same passport also gets the same seat back without a second charge, and a second entry gets `409` ([`backend/src/api.ts`](backend/src/api.ts) `seatAlreadyHeld`, `entryAlreadyUsed`; tests in [`backend/test/proof.test.ts`](backend/test/proof.test.ts)). |
| **ERC-8004 identity** | agentId **10270** in registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`, tokenURI [`/agent.json`](https://one1seat.vercel.app/agent.json), [registration tx `0xd76dd71f…`](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3). |
| **ERC-8021 attribution tag on counted txns** | Tag **`celo_f5886810da35`** applied via `@celo/attribution-tags` ([`backend/src/attribution.ts`](backend/src/attribution.ts), used by [`backend/src/chain.ts`](backend/src/chain.ts)) on every operator write. |
| **Celo mainnet; built during the event; public repo** | This repo. Mainnet config in [`backend/.env.example`](backend/.env.example); addresses below. |

## Architecture

One Node process runs the Express API, the Telegram bot and the chain watcher; state is one SQLite file. A React/Vite app and a participant agent CLI talk to the API. Contracts enforce the rules on-chain.

```mermaid
flowchart LR
    subgraph Clients
      WEB[Web app<br/>React + Vite]
      TG[Telegram<br/>grammY bot]
      AG[Agent CLI<br/>Self-signed]
    end
    subgraph OneSeat backend
      API[Express API<br/>requireHuman → x402 → seat]
      WATCH[Chain watcher<br/>chunked backfill + checkpoint]
      DB[(SQLite)]
    end
    subgraph Celo mainnet
      SELF[Self Agent ID registry]
      GIVE[OneSeatGiveaway]
      POLL[OneSeatPoll]
      X402[x402 facilitator]
    end
    WEB --> API
    TG --> API
    AG --> API
    API --> SELF
    API --> X402
    API --> GIVE
    API --> POLL
    WATCH --> GIVE
    WATCH --> POLL
    API --- DB
    WATCH --- DB
    X402 --> GIVE
```

- **[`backend/`](backend)**: the Express API (`api.ts`), the Self gate (`self.ts`), the x402 paywall (`x402.ts`), chain reads/writes with the attribution tag (`chain.ts`), giveaway/poll orchestration (`service.ts`), the event watcher with a chunked backfill and a stored checkpoint (`events.ts`, so it never scans genesis-to-latest), the grammY bot (`bot.ts`), the SQLite store (`db.ts`) and the public proof record (every gate decision, served via `GET /api/proof`).
- **[`web/`](web)**: the landing page and the sign-in-first app (browse and enter giveaways and polls, host from a wallet, verify a draw). Built with the tasteskill design kit; light editorial brand (Fraunces + Inter, lime accent).
- **[`contracts/`](contracts)**: `OneSeatGiveaway`, `OneSeatPoll`, `SelfGated` and `ISelfAgentRegistry`, with Hardhat tests.
- **[`examples/agent/`](examples/agent)**: a participant agent that signs with a Self Agent ID to join, enter and vote.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

## Security and privacy

- **No custody, no admin withdraw.** Giveaway funds are locked in the vault and can only leave to verified winners or back to the host. There is no admin withdraw path.
- **Keys.** OneSeat never asks anyone for a private key, seed phrase, card or password. An autonomous agent keeps its own key. For people on the website, OneSeat creates a Self agent for their account and **holds that agent's key, encrypted with AES-256-GCM** (`backend/src/accounts.ts`), so it can sign their entries and send a won prize to their payout address. That is custody of the account's agent wallet, said plainly; see [`audit.md`](audit.md) F-10. On the website a person takes part for free; the paying party is the autonomous agent over x402.
- **Sybil resistance** comes from Self's passport-backed nullifier, enforced one-seat-per-nullifier both on-chain and in the service layer.
- **How the web path is gated.** A person signs in on the web with an **account key that is only ever issued to a Self-verified seat** (registration runs the full Self flow). So the Self gate decides who can have a seat; the per-request Self *signature* is enforced on the agent routes (`POST /api/join`, `/giveaways/:id/enter`, `/polls/:id/vote`), where the contracts also re-check the human on-chain. The free web path is a convenience layer over a seat that Self already approved.
- **Self verifier configuration (deliberate, not weakening).** `self.ts` sets `sybilLimit(10)` and `replayProtection(false)` on purpose: (1) the Self registry allows up to **10 agents per human**, and OneSeat's whole point is that *many agents behind one person collapse to one seat*, so a `sybilLimit(1)` would wrongly reject a person who runs more than one agent: we set the limit to **10 (the registry's own cap)** so the check is enabled (the nullifier is returned) and matches the real ceiling, and we enforce **one-seat-per-nullifier ourselves**, in the DB and on-chain. (2) The x402 flow re-sends the *same* signed request once (first call → 402, retried with the payment header), which the SDK's in-memory replay cache would reject; replay cannot grant anything extra here because every seat/entry/vote is **idempotent on the human nullifier** (on-chain and in the service layer), and the x402 payment itself is single-use (EIP-3009 authorization), so a replayed request charges no one twice. An HTTP replay test (`backend/test/proof.test.ts`) sends the same signed join/entry twice and asserts one seat and one entry.
- **Secrets** come from the environment; `.env` files are git-ignored and documented in `.env.example`. API keys never reach the frontend. See [docs/DEPLOY.md](docs/DEPLOY.md) and [docs/RUNBOOK.md](docs/RUNBOOK.md).
- **Honest limits:** internally audited only ([`audit.md`](audit.md)), not independently. Use small amounts. The draw uses a future block hash (not a VRF). Self mainnet verification needs a real passport scan, which limits how fast participants can be onboarded.

## Run it locally

Requirements: Node 22+, pnpm 10 (`corepack enable`). No secrets are needed for a local dev run: the Self gate stays on, and x402 runs as a **dev passthrough** (join/enter complete on the Self signature alone, no real payment). Writing to chain or taking **live x402 payments** needs the operator key and the x402 keys (see Deploy). The live mainnet deployment has `X402_API_KEY` and `X402_PAY_TO` set, so its paywall is real (verified by the settlement txs above).

```bash
pnpm install
```

```bash
# contracts: deploy to Celo Sepolia (needs a funded test key)
cd contracts
cp .env.example .env     # PRIVATE_KEY, OPERATOR_ADDRESS
pnpm deploy:sepolia      # writes deployments/celoSepolia.json
```

```bash
# backend: point it at the deployed addresses
cd backend
cp .env.example .env     # NETWORK=testnet, GIVEAWAY_ADDRESS, POLL_ADDRESS, OPERATOR_PRIVATE_KEY, ...
pnpm dev                 # http://localhost:8080
```

```bash
# web app
cd web
echo "VITE_API_BASE=http://localhost:8080" > .env
pnpm dev                 # http://localhost:5173
```

```bash
# act as a participant (register a Self Agent ID first; see examples/agent/README.md)
cd examples/agent
cp .env.example .env     # AGENT_PRIVATE_KEY, API_BASE
pnpm agent whoami
pnpm agent join          # 401 if unregistered; a seat once a Self Agent ID is registered
pnpm agent enter 1
```

**The demo moment:** run `pnpm agent join` with an *unregistered* key → **401**. Register a Self Agent ID → the same call succeeds. Register a *second* agent under the *same passport* → it shares the one seat and cannot enter twice. Identity decides who gets served.

All tests (contracts + backend):

```bash
pnpm test
```

Contract suites `OneSeatGiveaway` and `OneSeatPoll` (nullifier dedup, provably-fair draws, no-custody, two-agents-one-seat: 29 tests); backend suites `accounts`, `api.accounts`, `bot`, `db`, `hosting`, `proof`, `registration`, `sweep` (49 tests). The internal security audit is in [`audit.md`](audit.md); how AI was used is in [`AI_USAGE.md`](AI_USAGE.md).

## Deploy

[docs/DEPLOY.md](docs/DEPLOY.md) and [docs/RUNBOOK.md](docs/RUNBOOK.md) cover the full mainnet path: enroll on loops.house for the attribution tag, create the x402 PayTo, register the Self Agent ID with a real passport, fund the operator, deploy the contracts, and host the backend (behind HTTPS) and the web app. The API runs on a VPS and the web app on Vercel.

## Celo mainnet addresses

Chain `42220`. Explorer: [celoscan.io](https://celoscan.io).

| What | Address |
| --- | --- |
| `OneSeatGiveaway` | [`0xB7b375668C93510E134cd3451bA5E8a4376e3A6a`](https://celoscan.io/address/0xB7b375668C93510E134cd3451bA5E8a4376e3A6a) |
| `OneSeatPoll` | [`0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69`](https://celoscan.io/address/0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69) |
| Self Agent ID registry | `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` |
| ERC-8004 IdentityRegistry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` (agentId **10270**, tokenURI [`/agent.json`](https://one1seat.vercel.app/agent.json)) |
| Operator / agent wallet (ours) | `0x8270c894048426Bde44D902156aE5C0324AA7F4e` (Self agentId 263) |
| x402 PayTo (seller) | `0x00d1E86040d88397F4eB187c38dC527F6659e486` |
| USDC (fee token) | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` |

**Live proofs** (verified on-chain by payer, recipient and amount, not just "a receipt exists"; `pnpm judge` re-checks these from a public RPC):

| Proof | Payer → recipient | Amount | Transaction |
| --- | --- | --- | --- |
| ERC-8004 agent registered (agentId 10270) | - | - | [`0xd76dd71f…f23e9db3`](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3) |
| x402 join settled | agent `0x8270…7F4e` → PayTo `0x00d1…e486` | **0.10 USDC** | [`0x4ee061c3…cf93ca62`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62) |
| x402 entry settled | agent `0x8270…7F4e` → PayTo `0x00d1…e486` | **0.02 USDC** | [`0x03009be3…f402945c`](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c) |
| x402 join settled | agent `0x8270…7F4e` → PayTo `0x00d1…e486` | **0.10 USDC** | [`0x237578fc…c8691baf`](https://celoscan.io/tx/0x237578fcae7ea9010248f57cca2a4f2feca6ba403d131a083d92b3e2c8691baf) |
| x402 entry settled (giveaway #3) | agent `0x8270…7F4e` → PayTo `0x00d1…e486` | **0.02 USDC** | [`0x16af758a…d0f369c5`](https://celoscan.io/tx/0x16af758a5e4c4557a441aaaece15f43218bcfac51b5921ee15fedd23d0f369c5) |
| x402 join settled, **outside participant** (Self agentId 232) | `0x0607…a527` → PayTo `0x00d1…e486` | **0.10 USDC** | [`0x1c412ef7…6830e86763`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763) |

Each x402 settlement moves USDC from the agent wallet to the PayTo and is **gasless for the agent** (the Celo facilitator relays an EIP-3009 `transferWithAuthorization`; the tx `from` is the relayer, the USDC `Transfer` is agent → PayTo). The **ERC-8021 attribution tag** `celo_f5886810da35` rides every transaction OneSeat *sends itself* (operator writes, payouts, and the host create-giveaway calldata); x402 fee settlements are not tagged (x402 has no tag field yet), which is why they are attributed by the **PayTo address** instead.

## Repository layout

```
backend/     Express API, Self gate, x402 paywall, chain watcher, grammY bot, SQLite store
  src/api.ts            routes (requireHuman → x402 → seat/entry/vote)
  src/self.ts           Self Agent ID verification (requireHuman, nullifier)
  src/x402.ts           x402 paywall (join + entry middleware, settlement)
  src/chain.ts          chain reads/writes, ERC-8021 attribution tag
  src/service.ts        giveaway/poll orchestration, private-link gating
  src/events.ts         event watcher: chunked backfill + stored checkpoint
  src/bot.ts            Telegram bot
  src/db.ts             SQLite schema and migrations
web/         landing page + sign-in-first app (React + Vite, tasteskill)
contracts/   OneSeatGiveaway, OneSeatPoll, SelfGated, ISelfAgentRegistry (Hardhat)
examples/    agent/  participant agent CLI (Self-signed join/enter/vote)
docs/        ARCHITECTURE.md, DEPLOY.md, RUNBOOK.md, DEMO.md, screenshots/
```

## Limitations

- **Future-block draws, not a VRF.** A block producer can influence a single hash. Suitable for community-scale drops; not for high-value lotteries.
- **Not independently audited.** Internally audited only ([`audit.md`](audit.md)). Use small amounts.
- **Onboarding speed.** Self mainnet verification needs a real passport scan, so participants cannot be onboarded in bulk instantly.
- **One process, one SQLite file.** Fine for community scale; a much larger deployment would split the watcher from the API.
- **Explorer rate limits.** Event backfill uses Forno as primary with an Alchemy fallback and a bounded block-range chunk, because public RPCs cap `eth_getLogs` ranges.

## Credits and licence

- **[Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/)** (`@selfxyz/agent-sdk`) for human-backed agent identity; **x402** (`@x402/core`, `@x402/express`, `@x402/evm`, `@x402/fetch`) and the Celo x402 facilitator for metered payments; **[`@celo/attribution-tags`](https://www.npmjs.com/package/@celo/attribution-tags)** for the ERC-8021 tag.
- Built with [grammY](https://grammy.dev), [Express](https://expressjs.com), [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), [viem](https://viem.sh), [React](https://react.dev), [Vite](https://vite.dev) and [Hardhat](https://hardhat.org).
- The web app and landing page use the tasteskill design kit (Fraunces + Inter).

MIT licence. See [LICENSE](LICENSE).
