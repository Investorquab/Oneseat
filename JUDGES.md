# For judges: verify OneSeat in 2 minutes

**One verified human, one seat.** OneSeat is a Self-gated, x402-metered access layer on **Celo mainnet**. You can confirm it works without a wallet, without keys, and without trusting us.

Landing page: **https://one1seat.vercel.app** · Open demo: **https://one1seat.vercel.app/#demo**

## Fastest: the open demo (no wallet)

Open **https://one1seat.vercel.app/#demo** (the "Open demo" button on the landing page). It runs live, in your browser, against the real backend and Celo mainnet, shows PASS/FAIL for each check below (including making the Self gate reject an unverified caller (`401`) in front of you), and on the same page shows the live proof counters, the on-chain settlements, and the recent decision feed:

1. Backend reachable
2. Running on Celo mainnet (chain `42220`)
3. **Self gate turns an unverified caller away with `401`, before any payment**
4. Every action is metered over x402 (0.10 USDC join · 0.02 USDC enter)
5. The proof record is live (served / turned away / metered counts)
6. Agent skill document published (`/skill.md`)
7. ERC-8004 registration resolves to **agentId 10270**
8. x402 settlements confirmed on-chain

## Same checks from a terminal

From a fresh clone (this script needs only Node 18+ and no install; building the project itself needs Node 22):

```bash
npm run judge
```

It runs 14 checks against the live deployment using only public URLs, Self's public API and a public Celo RPC, and exits non-zero if anything fails. Beyond the list above it verifies each x402 settlement by its USDC `Transfer` (payer, PayTo, amount), confirms our Self Agent ID **263** with `agent-api.self.xyz`, and reads the human nullifiers of the six outside participants from the Self registry to prove they are six different people, and checks that participant C's two agents (281 and 293) resolve to one person. Point it elsewhere with `API_BASE`, `WEB_BASE`, `CELO_RPC` env vars.

## The Self Agent ID requirements, one line each

| Requirement | Check it |
| --- | --- |
| Agent registered with Self Agent ID on mainnet | [`agent-api.self.xyz/api/agent/info/42220/263`](https://agent-api.self.xyz/api/agent/info/42220/263): verified, passport, `0x8270…7F4e` |
| x402 payment through Celo's facilitator | [`0x4ee061c3…`](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62) (ours), [`0x1c412ef7…`](https://celoscan.io/tx/0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763) (an outside participant, Self agentId 232) |
| Identity changes what the service does (file and line) | [`backend/src/self.ts#L42`](backend/src/self.ts#L42) `requireHuman()`, mounted before the paywall in [`backend/src/api.ts`](backend/src/api.ts) (`POST /api/join`, `POST /api/giveaways/:id/enter`); on-chain in [`contracts/contracts/SelfGated.sol#L32`](contracts/contracts/SelfGated.sol#L32) |
| Verified agent pays, unverified agent turned away | `401` live in the open demo; `402 → 200` in the settlements above |
| Two agents of one person share one limit | **Live on mainnet:** participant C's second agent (Self agentId 293, same nullifier as 281) was refused with `409 already_entered` before any payment ([README](README.md#one-person-two-agents-held-to-one-entry-live-on-mainnet)); `npm run judge` checks the shared nullifier. Also covered by [`backend/test/proof.test.ts`](backend/test/proof.test.ts) |
| ERC-8004 identity | agentId **10270** (a different registry from Self's), [registration tx](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3) |

## The demo video, by requirement

[2:36 on YouTube](https://youtu.be/QlH8AeTgm4k): the `401 → 402 → seat` flow at [0:46](https://youtu.be/QlH8AeTgm4k?t=46), the real product at [1:18](https://youtu.be/QlH8AeTgm4k?t=78), a real x402 settlement and ERC-8004 at [1:44](https://youtu.be/QlH8AeTgm4k?t=104). Full chapter table: [README](README.md#demo-video-chapter-by-chapter).

## Who has used it

**Named host: [Mini Kitchen](https://x.com/minikitchen_)** (`@minikitchen_`), an NFT community. The five outside people who entered giveaway #3 are Mini Kitchen members. Mini Kitchen also has the private giveaway #4 "VIP community drop" (0.20 USDT, 3 winners, invite only, live now; created in [`0x33c2eb83…`](https://celoscan.io/tx/0x33c2eb836cfc3d7edfa153e60bdc8c28914fe08623c02bb83a21da45005b91df) from our operator wallet on their behalf). Details: [README](README.md#named-host-mini-kitchen).

Six passport-verified people outside the team (Self agentIds 232, 273, 278, 281, 287, 288), each with a different human nullifier. Five entered giveaway #3 and one paid a 0.10 USDC x402 join with their own agent. Our own wallet (`0x8270…7F4e`, agentId 263) is labelled as ours. Wallet-by-wallet proof: [`CLAIMS.md`](CLAIMS.md) and the README's [Who uses it](README.md#who-uses-it).

## The deeper proof

- **Live decision feed:** https://one1seat.vercel.app/#demo shows every join/entry/vote and how OneSeat answered it, with Celoscan links.
- **Security:** the internal audit, with every finding kept, is in [`audit.md`](audit.md).
- **On-chain anchors:** [registration](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3) (ERC-8004 agentId 10270), [x402 join 0.10 USDC](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62), [x402 entry 0.02 USDC](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c).
- **Honest attribution:** [`CLAIMS.md`](CLAIMS.md) labels our own wallets, lists each outside participant with proof, and maps every claim to its evidence.
- **The code:** the gate order (identity → x402 → record) is in [`backend/src/api.ts`](backend/src/api.ts) and [`backend/src/self.ts`](backend/src/self.ts); it is covered by [`backend/test/proof.test.ts`](backend/test/proof.test.ts) and the contract/backend suites (`pnpm test`).

## What needs our verified identity

The full **paid** path (`402 → 200`, a real USDC settlement, a seat activated, and two agents under one passport sharing that seat) requires a real passport-verified Self identity, so we demonstrate it with our own agent and point to an outside participant's own paid join. See [`examples/agent`](examples/agent) and the recorded settlements above. The *rejection* half (`401`) you can trigger yourself from the judge console at any time.
