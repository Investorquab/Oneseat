# OneSeat internal security audit

This is an **internal** audit by the OneSeat team, not an independent one. We attacked the Self Agent ID gate, the x402 paywall, the one-seat-per-human rule, the web account path, the host endpoints, the contracts and the public proof record. We tested against the code, the local test suites, the **live backend** and **Celo mainnet**. Every finding we fixed was re-run. Fixed findings stay in the table below.

Landing page: **https://one1seat.vercel.app**

| | |
| --- | --- |
| Date | 2026-12-07 |
| Commit audited | the commit that adds this file |
| Network | Celo mainnet, chain `42220` |
| Contracts | `OneSeatGiveaway` `0xB7b375668C93510E134cd3451bA5E8a4376e3A6a`, `OneSeatPoll` `0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69` |
| Self Agent ID registry | `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` |
| Libraries | `@selfxyz/agent-sdk` 0.3.x, `@x402/express` 2.33.x, `@celo/attribution-tags` 0.7.x, `viem` 2.58.x, `express` 5.1.x |
| Automated tests | contracts 29 passing (Hardhat), backend 49 passing (Vitest), web production build, CI on every push |
| Live checks | `npm run judge`: 14/14 PASS against production |

## Summary

| Area | Checks | Result | Notes |
| --- | --- | --- | --- |
| Self Agent ID gate | missing headers, forged signature, gate order, raw-body signing | Pass | live `401` for both missing and forged signatures |
| One human, one seat | two agents of one person, re-join, re-entry, replay | Pass after fix | F-1 and F-2 fixed in `3c46823` |
| x402 paywall | payer = PayTo, failed handler, settlement capture | Pass after fix | F-4 fixed on 2026-12-05 |
| Contracts | unverified agent, duplicate person, operator-only commit, custody | Pass | 29 tests |
| Web accounts | bad account key, key storage, registration flooding | Pass, one accepted risk | F-10: OneSeat holds encrypted agent keys |
| Host endpoints | visibility and poll metadata without a valid host signature | Pass | live: refused |
| Private giveaways | entry without the invite token | Pass | enforced in the service, not just hidden in the UI |
| Proof record | leaks of nullifiers or personal data; team activity passed off as outside use | Pass | feed shows only a truncated address or "unverified caller", and marks each row team or independent |
| Dependencies | `pnpm audit --prod` | Pass after fix | F-13: one high advisory (`ws`), patched by an override |
| Draws | host or operator choosing the winner | Pass, with a stated limit | F-11: future block hash, not a VRF |

**13 findings: 10 fixed, 1 open (F-3, low), 2 accepted risks (F-10, F-11).** The worst possible impact of anything still open: an operator-side retry when two giveaways are created back to back. No path we found lets an unverified agent be served, lets one person hold two seats or two entries, or moves a prize anywhere except to a verified winner or back to the host.

## Threat model

OneSeat promises:

1. An agent with no valid Self Agent ID is turned away (`401`) **before** it is asked to pay.
2. One real person holds at most one seat, enters a giveaway once and votes once, however many wallets or agents they run.
3. A person is charged only for something they actually get: never twice for the same seat, never for a refused entry.
4. Prize money leaves the contract only to verified winners, or back to the host. There is no admin withdraw.
5. Nobody, including OneSeat and the host, can choose a winner after the entrant list is fixed.
6. OneSeat never stores passport data and never publishes a human nullifier.

The attacker: anyone on the internet who can send HTTP requests to the API and transactions to Celo; a real person who runs several Self agents and wallets and wants several entries; a host who wants to favour someone. We assume Self's registry and the Celo x402 facilitator behave as documented, and that the server and its environment variables are not compromised.

## Self Agent ID gate

- **Missing headers.** Live `POST /api/join` with no Self headers → `401 {"error":"Missing agent authentication headers"}`. Also `npm run judge` check 3, and `backend/test/proof.test.ts` "turns an unsigned join away (401)".
- **Forged signature.** Live `POST /api/join` with `x-self-agent-address` set to our own agent and a made-up `x-self-agent-signature` → `401 {"error":"Invalid signature"}`.
- **Gate before payment.** In `backend/src/api.ts`, `gate()` is mounted before `joinPaymentMiddleware()` and `entryPaymentMiddleware()`, so an unverified agent never sees a `402`.
- **Raw body.** `rawBodyJson()` in `backend/src/self.ts` keeps the exact request bytes for signature checks, so the signature is never checked against re-serialised JSON (a common mistake Self warns about).
- **On-chain check.** `SelfGated.humanOf()` (`contracts/contracts/SelfGated.sol#L32`) requires `isVerifiedAgent`, a non-zero agent id and a fresh proof, then reads the human nullifier. The giveaway and poll contracts use it on every entry and vote, including operator-committed ones. Tests: "rejects an unverified agent", "tallies verified voters and skips non-humans and duplicate people".

## One human, one seat

- **Keyed on the nullifier, not the wallet.** `seats`, `accounts`, tap entries and tap votes are keyed on the Self human nullifier (`backend/src/db.ts`). On-chain, `usedNullifier[id][nullifier]` (`OneSeatGiveaway.sol`). Tests: "counts two wallets of the same person as one vote", the giveaway two-agents-one-seat test, `db.test.ts`.
- **Second agent, same person.** Found F-1: the paywall ran before the seat check, so a second agent of the same person paid a second 0.10 USDC for a seat they already had. Fixed: `seatAlreadyHeld` returns the existing seat before the paywall with `charged: false`. Test: "a second agent of the same person gets the same seat back, before the paywall, with no second charge".
- **Live, on mainnet, with a real second agent.** Participant C registered a second Self agent (293) with the same passport as their first (281); the Self registry returns the same nullifier for both. Agent 293's `POST /api/giveaways/3/enter` got `409 already_entered` before any payment (2026-12-07 00:34 UTC, recorded in `/api/proof`). `npm run judge` re-checks the shared nullifier.
- **Second entry.** Found F-2: a repeat entry was asked to pay (`402`) before being refused. The settlement was cancelled, so no money moved, but the person was asked to sign a payment for nothing. Fixed: `entryAlreadyUsed` refuses with `409 already_entered` before the paywall. Test: "refuses a second entry by the same person with 409 before the paywall".
- **Replay.** The SDK's replay cache is off (F-6) because the x402 retry re-sends the same signed request. Test "a replayed signed join yields ONE seat, not two" sends an identical signed request twice and gets one seat. The x402 payment itself is an EIP-3009 authorization and can be used once.
- **Sybil limit.** `sybilLimit(10)` matches the registry's own cap of 10 agents per human. A lower limit would turn away a real person for running several agents. One-per-person is enforced by OneSeat, as above.

## x402 paywall

- **Payer equals PayTo.** Found F-4: `X402_PAY_TO` was set to the buyer's own address, so the facilitator refused every payment (`self_payment_rejected`), which the SDK showed as an empty `402 {}`. Fixed by using a separate seller address. Settlement logging added so a refusal now prints its reason.
- **Charged only on success.** The x402 Express middleware settles after the handler and cancels the settlement when the handler returns `>= 400`. A failed entry (closed, private, no seat) is never charged.
- **Real settlements.** `npm run judge` checks each settlement's USDC `Transfer` log for payer, PayTo and exact amount: `0x4ee061c3…` (0.10), `0x03009be3…` (0.02), and the outside participant's `0x1c412ef7…` (0.10).

## Contracts

- 29 Hardhat tests: nullifier dedup, unverified agents rejected, two wallets of one person count once, operator-only `commitEntrants` / `commitVotes`, bad options and late votes revert, draws from a future block hash, payouts only to winners or back to the host.
- No admin withdraw path exists in `OneSeatGiveaway.sol`. Prize tokens are validated on creation.

## Web accounts

- **Bad account key.** Live `POST /api/giveaways/3/enter` with a made-up `x-oneseat-account-key` → `401 bad_account_key`.
- **Key storage.** Account keys are 32 random bytes. The database stores their SHA-256 for lookup plus an AES-256-GCM encrypted copy (`backend/src/accounts.ts`). Account keys and agent keys are never returned over HTTP or logged.
- **Who can get an account.** An account is created only after the full Self registration flow returns a verified agent, one account per human nullifier (`accounts.nullifier PRIMARY KEY`).
- **Flooding.** Registration starts are rate-limited per client address and return `429` (F-7).
- **Custody.** OneSeat creates and holds each web account's Self agent key so it can sign entries and sweep a won prize to the person's payout address. Accepted and disclosed as F-10.

## Host endpoints and private giveaways

- `POST /api/giveaways/:id/meta` and `POST /api/polls/:id/meta` require a signature from the on-chain host's address (`verifyMessage` in `backend/src/service.ts`). Live, a made-up signature was refused (`400`).
- Private giveaways need the invite token from the share link (`joinToken`, checked in `enterGiveaway`). Telegram private giveaways also refuse anyone who joined the group after the giveaway started.

## Proof record and privacy

- `GET /api/proof` shows only a truncated agent address or "unverified caller", never a nullifier. It also splits served humans and x402 payments into **team** and **independent**, by human nullifier: anyone who has ever acted through a team wallet (`TEAM_ADDRESSES`, always including `0x8270…7F4e`) counts as team, so a teammate's second agent cannot be passed off as an outside user. Test: "counts a teammate's second agent as team, and anyone else as independent". Test: "exposes totals and a privacy-safe feed (no raw nullifier)". Checked live on 2026-12-07.
- OneSeat never receives passport data, only the nullifier, the agent address and the agent id from Self.

## Findings

| ID | Severity | What was wrong, and its impact | Fix and re-check |
| --- | --- | --- | --- |
| F-1 | Medium | A second agent of a person who already had a seat paid another 0.10 USDC join fee for the same seat. Breaks promise 3. | `seatAlreadyHeld` before the paywall in `backend/src/api.ts` (`3c46823`). Re-checked by the new test in `backend/test/proof.test.ts`. |
| F-2 | Low | A repeat entry was asked to pay (`402`) before being refused. No money moved (settlement cancelled on `400`), but the person was asked to sign a payment for nothing. | `entryAlreadyUsed` returns `409` before the paywall (`3c46823`). New test in `backend/test/proof.test.ts`. |
| F-3 | Low (open) | Creating two giveaways back to back from the operator can fail the second with `ERC20: transfer amount exceeds allowance`: `approveGiveawaySpend` approves the exact prize after reading the allowance, and a quick second create can read a stale value. Operator-side only; no funds at risk. | Workaround: create giveaways one at a time. Planned fix: re-read the allowance after the approve receipt, or approve once for a larger amount. |
| F-4 | High | `X402_PAY_TO` was the buyer's own address, so every paid request failed with an empty `402`. | Separate seller address; facilitator logging added (`9f7de83`, `946d221`). First real settlement `0x4ee061c3…`. |
| F-5 | Medium | The Self verifier was given a comma-separated RPC list and could not reach the chain, so verified agents were refused. | Pass only the first URL to the verifier (`fafa960`). |
| F-6 | Medium | The SDK's replay cache rejected the x402 retry (the same signed request sent twice by design), so paid joins failed. | Replay cache off; joins, entries and votes are idempotent on the nullifier (`ce7bb49`); HTTP replay test added (`d6b5414`). |
| F-7 | Low | Self registration starts could be flooded from one client. | Rate limit by forwarded client address, `429` (`0035ac7`). |
| F-8 | Low | The event watcher asked public RPCs for block ranges they refuse, so draws could go unseen. | Chunked backfill with a stored checkpoint (`47cfaad`); RPC retries and fallbacks (`8c811ef`). |
| F-9 | Low | Pending entries could be committed out of order, and rows not sent were marked as committed. | Commit in arrival order, mark only the rows sent (`bbae133`). |
| F-10 | Accepted risk | OneSeat holds each web account's Self agent key (encrypted, AES-256-GCM under `ACCOUNT_ENC_KEY`). Someone with the server and that key could act as those agents and move prizes that have not been swept yet. | Disclosed in the README. Keys never leave the server or appear in logs. People can set a payout address so won prizes are swept to their own wallet. Autonomous agents keep their own keys. |
| F-11 | Accepted risk | Draws use a future block hash, not a VRF. A block producer could influence one hash. | Stated in the README. Fine for community-scale prizes, not for high-value lotteries. |
| F-12 | Low | The docs and landing terminal called the ERC-8004 id (10270) a "Self Agent ID". The Self agentId is 263. A reviewer checking Self's API with 10270 would find the wrong record. | Fixed in `web/src/App.tsx` (`b1eac4d`) and the docs (`47e7ed0`); `npm run judge` now checks Self agentId 263 (`524fd9f`). |
| F-13 | Low | `pnpm audit --prod` reported one high advisory: `ws` below 8.23.0 (memory exhaustion via unbounded pong, GHSA-37g9-w4hg-h9qr), pulled in through `viem > isows`. The backend talks to Celo over HTTP, not websockets, so it was not reachable in practice. | `overrides` in `pnpm-workspace.yaml` forces `ws >= 8.23.0`; `pnpm audit --prod` now reports no known vulnerabilities. |

## Limitations

- Internal only. No outside firm reviewed the code or contracts.
- Not tested: a compromised server or leaked `ACCOUNT_ENC_KEY`, or the facilitator or Self registry misbehaving (both trusted).
- Not load-tested beyond community scale. One process and one SQLite file.
- The live x402 paid path was exercised with our own agent and one outside participant, not at volume.
- We cannot see what happens inside the Self app or the Celo x402 facilitator. We check only their results (registry reads, settlement logs).
