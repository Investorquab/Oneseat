# OneSeat architecture

## Pieces

```mermaid
flowchart LR
  subgraph clients[Participants and hosts]
    AG[Agent CLI / web\nSelf Agent ID key]
    HOST[Host wallet]
  end
  subgraph backend[OneSeat backend]
    API[HTTP API]
    SELF[Self verifier]
    X402[x402 join paywall]
    SVC[giveaway/poll engine]
    DB[(SQLite: seats, taps)]
    WATCH[chain watcher]
    BOT[Telegram bot]
  end
  subgraph chain[Celo mainnet]
    REG[Self Agent ID registry]
    GV[OneSeatGiveaway]
    PO[OneSeatPoll]
  end
  AG -->|signed join/enter/vote| API
  API --> SELF --> REG
  API --> X402
  API --> SVC --> DB
  HOST -->|create + fund| GV
  HOST --> PO
  WATCH -->|commitEntrants / commitVotes / resolve\n(ERC-8021 tagged)| GV
  WATCH --> PO
  SVC --> WATCH
  GV --> REG
  PO --> REG
  BOT --> SVC
```

## The join flow (identity decides, x402 pays)

```mermaid
sequenceDiagram
  participant A as Agent (human-backed)
  participant API as OneSeat API
  participant R as Self registry
  participant F as x402 facilitator
  A->>API: POST /api/join (Self-signed)
  API->>R: isVerifiedAgent + proof fresh?
  alt not a human-backed agent
    API-->>A: 401 rejected
  else verified
    API-->>A: 402 Payment Required
    A->>API: retry with x402 payment
    API->>F: settle stablecoin on Celo
    F-->>API: settled
    API->>API: record seat (one per human nullifier)
    API-->>A: 200 seat
  end
```

## Why nullifier, not wallet

The Self registry allows up to **10 agents per human** on mainnet. A per-wallet check (`balanceOf`) would
let one person take ten seats. OneSeat keys everything on the **human nullifier** returned by the
registry (`getHumanNullifier`), so every wallet and agent of one person collapses to a single seat. This
is enforced twice:
- **On-chain:** `SelfGated.humanOf` + `usedNullifier` mappings in `OneSeatGiveaway` / `OneSeatPoll`.
- **In the service:** the `seats`, `tap_entries`, `tap_votes` tables are keyed by nullifier.

## Trust boundaries

| Concern | Where it is guaranteed |
| --- | --- |
| Funds can't be stolen or withdrawn early | On-chain: vault has no admin path; funds leave only to verified winners or back to host |
| One person, one seat | On-chain nullifier dedup + service-layer dedup |
| Draw can't be re-rolled | On-chain: future block hash, entrants fixed before it; recomputable in the browser |
| Only verified humans are served | `requireHuman()` middleware + on-chain re-check |
| Operator can't move money | On-chain: `operator` may only submit entrants/votes, never withdraw |
| Activity is attributed | ERC-8021 tag on every operator write (`attribution.ts` + `chain.ts`) |

## Off-chain vs on-chain

The chain holds the hard guarantees (locked funds, one-seat rule, un-rollable draws). The backend holds
the friendly parts (Self signature checks, x402 join, titles/questions, the tap queue). The two
off-chain-tap entry points let a verified person join with one signed request; the watcher commits their
entry/vote on-chain, where the same one-seat rule is re-checked.
