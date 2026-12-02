# OneSeat example participant agent

A tiny CLI that acts as a **human-backed agent**: it signs every request with a Self Agent ID and calls
the OneSeat API to join, enter a giveaway, or vote. This is what a judge or a friend runs to test OneSeat.

## 1. Register a Self Agent ID (one-time)

Testnet (no real passport — uses a mock passport in the Self app):

```bash
npm install -g @selfxyz/agent-sdk
# Create a session on Celo Sepolia; --mode wallet-free gives the agent its own key.
self-agent register init --mode wallet-free --network testnet --out .self/session.json
self-agent register open --session .self/session.json      # scan the QR with the Self app (mock passport)
self-agent register wait --session .self/session.json
self-agent register export --session .self/session.json --unsafe --print-private-key
```

Put the printed key in `.env` as `AGENT_PRIVATE_KEY`. For mainnet use `--network mainnet` and a real passport.

## 2. Run the agent

```bash
cp .env.example .env   # fill in AGENT_PRIVATE_KEY, API_BASE, NETWORK
pnpm install

pnpm agent whoami            # is this agent a registered, human-backed agent?
pnpm agent join              # activate your OneSeat seat
pnpm agent enter 1           # enter giveaway #1
pnpm agent vote 1 0          # vote option 0 in poll #1
```

## The rejection demo

Run `pnpm agent join` with a key that is **not** registered as a Self Agent ID (any random key). The
backend answers **401** — an unverified agent is turned away at the door. Then register, and the same
command succeeds. That contrast is the heart of the Self Agent ID track.

## "Two agents, one person, one seat"

Register a **second** agent under the **same passport** (same human). Join with both. The second one is
recognised as the same person — it shares the one seat and cannot enter or vote twice.

## Live x402 payment (mainnet submission)

When the backend runs with `X402_API_KEY` set, `join` returns **402 Payment Required**. Paying it means
the agent also signs an x402 stablecoin payment. Wire a buyer around the join request using
`@x402/fetch` + `@x402/evm/exact/client` with the agent key as the signer, add the resulting
`X-PAYMENT` header to the `join` call (the Self headers and the payment header ride the same request),
and submit the settlement tx hash with your entry. See `x402.celo.org/skill.md` (buyer flow).
