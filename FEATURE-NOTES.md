# OneSeat Accounts + in-browser Self registration + groupable Telegram bot

Branch: `feature/accounts-bot` (not merged to `main`). Everything here is additive: the contracts are
unchanged, and the x402 join endpoint (`/api/join`), the Self-signed agent endpoints and
`examples/agent` work exactly as before.

## What was built

### A. OneSeat Accounts (`backend/src/accounts.ts`, `backend/src/db.ts`)
- New `accounts` table, one row per Self human nullifier (`nullifier` is the primary key, so one real
  person = one account):
  `nullifier, agent_address, agent_id, agent_key_enc, account_key, account_key_enc, payout_address, created_at`.
- `agent_key_enc` is the exported Self agent private key, encrypted with AES-256-GCM
  (random 12-byte IV, auth tag, format `v1:<base64url(iv|tag|ciphertext)>`) under `ACCOUNT_ENC_KEY`.
- The account key is a random 32-byte base64url bearer token. The database never stores it in clear:
  `account_key` holds its SHA-256 (UNIQUE, used for lookup) and `account_key_enc` an encrypted copy, so a
  person who verifies with Self again gets the same account and key back (account recovery) instead of
  a second account.
- Helpers: `createAccount` (dedup by nullifier), `getAccountByKey`, `getAccountByNullifier`,
  `getAccountByAgentAddress`, `setPayout` (validates the address, rejects zero and the agent wallet
  itself), `withAgentKey` (decrypts the agent key in memory only, for the sweep), `publicProfile`
  (never includes keys or ciphertexts), `requireAccount()` middleware, Telegram link helpers.
- Other new tables: `tg_links` (Telegram id to nullifier), `pending_giveaways` (host-funded giveaways
  waiting for the host's tx), `chat_links` (where to announce a giveaway/poll), `winnings` (prizes won by
  account agent wallets, `held` or `swept`), `kv` (watcher block cursor).

### B. In-browser Self registration (`backend/src/registration.ts`)
- `POST /api/account/register/start` calls `requestRegistration({ mode: "wallet-free", network })`,
  keeps the session in memory under a random `sessionId`, and returns `{ sessionId, scanUrl, deepLink }`.
- In the background the server waits for completion (30 minute SDK window), then immediately calls
  `exportKey()` (so the export window is never missed even if the browser tab is closed), reads the
  nullifier with `getHumanNullifier(getAgentId(pad(agentAddress)))` (retried while the registry catches
  up) and creates or returns the account.
- `GET /api/account/register/status?sessionId=...` returns `{ status: "pending" }`, then
  `{ status: "ready", accountKey, agentAddress, agentId, existing }`, or `expired` / `failed` with a reason.
  Sessions are pruned after 45 minutes; starts are rate limited per client IP (5 per 10 minutes).
- Web: Account tab, "Verify with Self" renders `<img src={scanUrl}>` plus the deep link, polls status,
  then shows the account key with "Save this account key - it is how you log in anywhere" and stores it
  in `localStorage` (`oneseat.accountKey`).

### C. Cross-device login
- `POST /api/account/login` (account key in header `x-oneseat-account-key` or JSON `accountKey`) returns
  the public profile: `agentAddress, agentId, payoutAddress, hasSeat, telegramLinked, stats`.
- `POST /api/account/payout { payoutAddress }` sets (or clears with `null`) the payout address.
- Web: "Log in with account key" on any device; profile view with payout form, "Sweep now",
  show-key toggle for Telegram linking, log out.

### D. Participation + non-custodial winnings
- `POST /api/giveaways/:id/enter` and `POST /api/polls/:id/vote` accept an account key. Requests that
  carry one take the account route; everything else falls through to the original Self-signed route, so
  agents are unaffected. The tap is recorded with the existing `db.addTapEntry` / `addTapVote` keyed by
  the account's nullifier, and the existing watcher commits the account's `agent_address` on-chain
  (a verified Self agent, so it passes `SelfGated.humanOf` and is deduped by nullifier on-chain too).
  Accounts do not need the paid x402 seat (they proved a unique human at registration); the agent path
  still requires it.
- Winnings (`backend/src/sweep.ts`, `backend/src/events.ts`): the watcher scans `Resolved` events,
  records a `held` winning for every winner that is an account agent wallet, and sweeps it to the
  account's `payout_address` with an ERC-8021 tagged ERC-20 `transfer` signed by the agent key. Gas: in
  `celo` mode the operator drips just enough CELO to the agent wallet first (tagged); in `fee-currency`
  mode the agent pays in `SWEEP_FEE_CURRENCY` and a small reserve is held back. With no payout address
  the prize is held and the person is DM'd once on Telegram (and sees it on the web) until they set one.
  `POST /api/account/sweep` triggers the same sweep manually (also sweeps any USDC on the agent wallet).
  One sweep per account runs at a time.

### E. Groupable Telegram bot (`backend/src/bot.ts`, `backend/src/bot-helpers.ts`)
Optional: disabled without `TELEGRAM_BOT_TOKEN`.
- `/start` explains OneSeat, with a "Verify with Self" button (only when `WEB_URL` is public https;
  otherwise a text link) and how to link.
- `/verify` (DM): the web verify link and `/link <account key>` instructions.
- `/link <accountKey>` (DM): binds the Telegram id to the account, then deletes the message holding the
  key. In a group it deletes the message and refuses. Several Telegram ids may link to one person; they
  still count once.
- `/mystatus`, `/mykey` (the key lives on the web), `/stats`, `/help`.
- `/giveaway amount=0.5 winners=1 rule=random duration=60m [title=Launch_raffle]` in a group, admins
  only (`getChatMember` administrator/creator). The host must be a linked account whose Self agent is
  verified with a fresh proof. The bot DMs the two transactions (`to` / `value` / `data`) to send from
  the host's own wallet: USDC `approve`, then `createGiveaway(..., OffChainTap, drawBlock)`. Calldata
  carries the ERC-8021 suffix. When the watcher sees the matching `GiveawayCreated` it posts the
  giveaway in the group with an inline Enter button. `/giveaway <id>` still shows status.
- `/poll Question? | Opt A | Opt B [| dur=1h]` in a group, admins only, linked account. Polls hold no
  funds, so the operator opens them on-chain (tagged) and the bot posts one inline button per option.
  `/poll <id>` still shows status.
- Buttons `enter:<id>` and `pv:<id>:<option>`: require a linked account, check group membership, record
  the tap by nullifier, answer with alerts (entered, already entered, closed, not linked, not a member).
- Notifier (used by the watcher): giveaway live, resolved (winners + seed + tx, pointing to the
  in-browser draw check), "you won" DM to linked winners, payout-needed DM, prize-sent DM.
- `/newgiveaway` and `/newpoll` (operator-funded, `ADMIN_TELEGRAM_IDS`) are kept; in a group they now
  also post with buttons.

### F. Kept intact
`/api/join` (Self gate + x402), `/api/seat`, Self-signed enter/vote, the example agent, the watcher's
commit/resolve loop and every existing web tab.

## Trust model
- OneSeat holds each account's Self identity key, encrypted at rest with `ACCOUNT_ENC_KEY`, so the account
  works on any device without the person managing a key. This is custody of the identity key, not funds.
- Funds are non-custodial: giveaway prizes stay locked in the contract until the draw, are paid to the
  agent wallet, and are swept to the person's own `payout_address`. OneSeat signs nothing with the agent
  key except that sweep, and the sweep can only send to the payout address.
- The account key is a bearer credential for identity, entries, votes, the payout address and triggering
  the sweep. It cannot send funds anywhere else. Note: whoever holds the key can change the payout
  address, so it must be kept private like a password (the bot deletes `/link` messages; the web keeps it
  in `localStorage` only).
- One real human = one account (primary key on the nullifier), and the contracts dedup entrants by the
  same nullifier on-chain.
- Keys are never logged and never returned over HTTP (only the account key, once, to the person who just
  scanned, and again on re-verification).

## New environment variables (`backend/.env.example`)
| Var | Purpose |
| --- | --- |
| `ACCOUNT_ENC_KEY` | 32-byte AES-256-GCM key (64 hex or base64). Required for accounts; unset => account endpoints answer 503. Back it up; losing it makes stored agent keys unreadable. |
| `WEB_URL` | Public web app URL for the bot's verify link (defaults to `PUBLIC_URL`). |
| `BLOCK_TIME_SECONDS` | Block time used to turn Telegram durations into a draw block (default 1). |
| `SWEEP_GAS_MODE` | `celo` (default, operator drips CELO) or `fee-currency`. |
| `SWEEP_FEE_CURRENCY` | Fee adapter for `fee-currency` mode (defaults to `FEE_CURRENCY`). |
| `SELF_AGENT_API_BASE` | Optional Self Agent ID API override, read by the SDK. |

Reused: `NETWORK`, `CELO_RPC_URL`, `OPERATOR_PRIVATE_KEY`, `FEE_CURRENCY`, `GIVEAWAY_ADDRESS`,
`POLL_ADDRESS`, `SELF_AGENT_REGISTRY`, `ATTRIBUTION_CODE`, `TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_IDS`,
`PUBLIC_URL`. The Self registration itself needs no API key.

## How to test

### Automated
```bash
pnpm install
pnpm --filter @oneseat/contracts test
pnpm --filter @oneseat/backend exec tsc -p tsconfig.json --noEmit
pnpm --filter @oneseat/backend test        # 38 tests: accounts, registration, sweep, events, API, bot
pnpm --filter @oneseat/web build
pnpm --filter @oneseat/example-agent exec tsc -p tsconfig.json --noEmit
```
New backend tests: `test/accounts.test.ts` (encryption, dedup by nullifier, account key auth),
`test/registration.test.ts` (pending/ready/expired/failed, export once, same human gets the same
account), `test/sweep.test.ts` (mock chain: hold without payout, sweep only to payout, fee reserve,
errors, watcher step, event matching), `test/api.accounts.test.ts` (HTTP endpoints and routing next to
the Self-signed path), `test/bot.test.ts`, `test/hosting.test.ts` (funding calldata).

### End to end on Celo Sepolia (mock passport)
1. Deploy the contracts to Celo Sepolia (`pnpm --filter @oneseat/contracts deploy:sepolia`) or reuse an
   existing Sepolia deployment. Fund the operator wallet with a little Sepolia CELO (operator gas and
   sweep drips) and, for hosting, a host wallet with Sepolia CELO and testnet USDC
   (`0x01C5C0122039549AD1493B8220cABEdD739BC44E`).
2. `backend/.env`: `NETWORK=testnet`, `GIVEAWAY_ADDRESS`, `POLL_ADDRESS`, `OPERATOR_PRIVATE_KEY`,
   `ACCOUNT_ENC_KEY` (generate as shown in `.env.example`), optionally `TELEGRAM_BOT_TOKEN`,
   `WEB_URL` (public https URL of the web app, for the bot button) and `ATTRIBUTION_CODE`.
3. Start: `pnpm --filter @oneseat/backend dev` and `VITE_API_BASE=http://localhost:8080 pnpm --filter @oneseat/web dev`.
   The banner should say `Accounts: enabled`.
4. Web, Account tab, "Verify with Self": scan the QR with the Self app using a mock passport (Self
   supports mock documents for testnet registrations; see the Self docs for creating one in the app).
   When the page shows the account key, save
   it, continue, and confirm the profile shows your agent address.
5. Open the web app in another browser, "Log in with account key", paste the key: same account.
   Verify again with the same mock passport: you get the same account key back (no second account).
6. Set a payout address (a wallet you control). Host a giveaway from the Host tab (or seed one with
   `pnpm --filter @oneseat/backend seed`) with a short draw window, then press Enter on it in the
   Giveaways tab. Within one watcher tick (15s) the agent address is committed on-chain
   (`getEntrants`). Press Enter again: "already entered".
7. After the draw block, the watcher resolves the giveaway. If you won, the winning is recorded and swept
   to your payout address (check the USDC balance of the payout address and the tagged transfer from the
   agent wallet). Without a payout address the prize shows as "waiting to be swept" on the Account tab;
   set one and press "Sweep now" (or wait a tick).
8. Vote in a poll from the Polls tab; a second vote is rejected.
9. Telegram: DM the bot `/start`, `/verify`, `/link <account key>` (the message is deleted), `/mystatus`.
   Add the bot to a group as admin. As a group admin run
   `/giveaway amount=0.1 winners=1 rule=random duration=10m`, send the two DM'd transactions from your
   wallet, and the bot posts the giveaway with an Enter button. Tap Enter from a linked account
   (and from an unlinked one to see the prompt). Run `/poll Best? | A | B | dur=15m` and tap an option.
   When the giveaway resolves the group gets the winners and seed, and the winner gets a DM.
10. Regression: run the example agent against the same backend (`/api/join` with x402, then enter/vote
    with the Self signature) to confirm the original agent path is unchanged.

## Notes and limits
- Registration sessions live in memory; a backend restart drops pending sessions (the person starts
  again; completed accounts are in the database).
- A Telegram-hosted giveaway is matched to its `GiveawayCreated` event by token, prize, winners, rule and
  draw block. The host should send the DM'd transaction unchanged and before the draw block.
- The watcher starts scanning events at the current head on first run and persists its cursor in `kv`.
- Mainnet (chainId 42220) is the real target: set `NETWORK=mainnet`, the mainnet contract addresses and
  `ATTRIBUTION_CODE` before the first mainnet transaction.
