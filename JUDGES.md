# For judges — verify OneSeat in 2 minutes

**One verified human, one seat.** OneSeat is a Self-gated, x402-metered access layer on **Celo mainnet**. You can confirm it works without a wallet, without keys, and without trusting us.

Landing page: **https://one1seat.vercel.app** · Open demo: **https://one1seat.vercel.app/#demo**

## Fastest: the open demo (no wallet)

Open **https://one1seat.vercel.app/#demo** (the "Open demo" button on the landing page). It runs live, in your browser, against the real backend and Celo mainnet, shows PASS/FAIL for each check below — including making the Self gate reject an unverified caller (`401`) in front of you — and on the same page shows the live proof counters, the on-chain settlements, and the recent decision feed:

1. Backend reachable
2. Running on Celo mainnet (chain `42220`)
3. **Self gate turns an unverified caller away — `401`, before any payment**
4. Every action is metered over x402 (0.10 USDC join · 0.02 USDC enter)
5. The proof record is live (served / turned away / metered counts)
6. Agent skill document published (`/skill.md`)
7. ERC-8004 registration resolves to **agentId 10270**
8. x402 settlements confirmed on-chain

## Same checks from a terminal

From a fresh clone (Node 18+, nothing else to install):

```bash
npm run judge
```

It verifies the live deployment using only public URLs and a public Celo RPC, and exits non-zero if anything fails. Point it elsewhere with `API_BASE`, `WEB_BASE`, `CELO_RPC` env vars.

## The deeper proof

- **Live decision feed:** https://one1seat.vercel.app/#demo — every join/entry/vote and how OneSeat answered it, with Celoscan links.
- **On-chain anchors:** [registration](https://celoscan.io/tx/0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3) (agentId 10270), [x402 join 0.10 USDC](https://celoscan.io/tx/0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62), [x402 entry 0.02 USDC](https://celoscan.io/tx/0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c).
- **Honest attribution:** [`CLAIMS.md`](CLAIMS.md) lists our own team/test wallets so none of the recorded activity is mistaken for independent outside usage, and maps every claim to its evidence.
- **The code:** the gate order (identity → x402 → record) is in [`backend/src/api.ts`](backend/src/api.ts) and [`backend/src/self.ts`](backend/src/self.ts); it is covered by [`backend/test/proof.test.ts`](backend/test/proof.test.ts) and the contract/backend suites (`pnpm test`).

## What needs our verified identity

The full **paid** path (`402 → 200`, a real USDC settlement, a seat activated, and two agents under one passport sharing that seat) requires a real passport-verified Self identity, so we demonstrate it with our own agent — see [`examples/agent`](examples/agent) and the recorded settlements above. The *rejection* half (`401`) you can trigger yourself from the judge console at any time.
