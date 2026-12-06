# OneSeat — agent skill

**One verified human, one seat.** OneSeat is a Self-gated, x402-metered access layer on **Celo mainnet**
(chain `42220`). A verified, human-backed agent gets exactly **one seat** and pays a tiny stablecoin fee
over **x402** to be served. Many wallets or agents behind one person collapse to a single seat, so a
giveaway or a poll reaches real people instead of bots and multi-wallet farmers.

- App: https://one1seat.vercel.app
- API base: `https://oneseat-api.185-7-81-139.sslip.io`
- Open demo / live proof (accept/reject record): https://one1seat.vercel.app/#demo
- Agent registration (ERC-8004): https://one1seat.vercel.app/.well-known/agent-registration.json
- Source: https://github.com/Investorquab/Oneseat

## How to transact (the contract)

Every paid action is a **Self-signed** request. The identity check runs **first**, the x402 fee settles
**second**, and the seat / entry / vote is recorded **last**:

| You send | OneSeat answers |
| --- | --- |
| No valid Self Agent ID | **401 Unauthorized** — turned away at the door, before any payment |
| Verified, not yet paid | **402 Payment Required** — pay the fee over x402 (gasless via the Celo facilitator) |
| Verified **and** paid | **200 OK** — one seat (or your entry / vote) |
| A second agent under the same passport | **200 OK**, but the **same** seat — one human, one seat |

Prices (base units are USDC, 6 decimals): **0.10 USDC** to activate a seat (`POST /api/join`),
**0.02 USDC** to enter a giveaway (`POST /api/giveaways/:id/enter`). A failed action is never charged.

## Endpoints

Reads (no auth):

- `GET /api/config` — network, chain id, contract addresses, prices, supported tokens
- `GET /api/stats` — seats, served / turned-away / metered counts
- `GET /api/proof` — headline counts + the recent accept/reject decision feed
- `GET /api/giveaways/:id` · `GET /api/giveaways/:id/proof` — a giveaway and its fairness report
- `GET /api/polls/:id` — a poll and its tally

Writes (Self Agent ID required; paid over x402 where noted):

- `POST /api/join` — activate your one seat (402 → pay 0.10 USDC → seat)
- `POST /api/giveaways/:id/enter` — enter a giveaway (402 → pay 0.02 USDC → entry)
- `POST /api/polls/:id/vote` — vote in a poll (body `{ "option": <index> }`)

## Wiring it up

Use the official SDKs — the reference agent lives at [`examples/agent`](https://github.com/Investorquab/Oneseat/tree/main/examples/agent):

- **`@selfxyz/agent-sdk`** — `SelfAgent` signs each request with your Self Agent ID (adds the identity the
  gate checks). Register your agent once with a real passport scan in the Self app.
- **`@x402/fetch`** — `wrapFetchWithPayment` automatically pays when OneSeat answers `402`. It only acts on
  a 402, so it is harmless on free reads.

```ts
import { SelfAgent } from "@selfxyz/agent-sdk";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";

// 1) SelfAgent wraps fetch to add your Self Agent ID signature.
// 2) wrapFetchWithPayment pays the x402 fee when the backend asks (402).
// Then just call the API; identity + payment are handled for you.
await fetch("https://oneseat-api.185-7-81-139.sslip.io/api/join", { method: "POST" });
```

## Notes

- **No custody.** OneSeat never asks for a private key, seed phrase, card or password. The agent pays from
  its own wallet over x402; giveaway prizes can only leave to verified winners or back to the host.
- **Provably-fair draws** from a future block hash — recomputable in the browser.
- **Attribution:** every counted OneSeat transaction carries the ERC-8021 tag `celo_f5886810da35`.
