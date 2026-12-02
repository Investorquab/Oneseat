# OneSeat — one verified person, one seat

**Sybil-proof giveaways and polls on Celo, where each real person counts exactly once.**

Online giveaways, airdrops and community votes reward whoever controls the most wallets. OneSeat uses
[Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/) — an on-chain proof that one real, unique
person stands behind an agent — so fifty wallets collapse to **one seat**. A host locks a prize or opens a
poll; only verified, human-backed agents can claim once or vote once; winners are drawn provably-fair and
anyone can recompute the result. Payments run over **x402** on Celo mainnet.

> Built for the **Agents Open for Business** hackathon (Celo), Self Agent ID track. Work in progress.

## Monorepo
| Package | What it is |
| --- | --- |
| `contracts/` | Solidity: the giveaway vault and poll, gated by the Self Agent ID registry (one entry per human nullifier). |
| `backend/` | Node API + Telegram bot + chain-watcher: Self verification, x402 join/activation, giveaway/poll orchestration. |
| `web/` | The website: join, giveaways, polls, and in-browser draw verification. |

## Status
Under active development during the hackathon. See each package's README as it lands.

## License
MIT — see [LICENSE](./LICENSE).
