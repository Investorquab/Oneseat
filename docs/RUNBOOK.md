# OneSeat - mainnet runbook

Everything that must happen to turn the tested testnet build into a scored mainnet entry. The steps marked
**🔑 you** need your wallet, passport or accounts and can't be automated.

## 0. Before anything - the attribution tag
**🔑 you** Your loops.house entry already has an **ERC-8021 attribution code**: **`celo_f5886810da35`**.
Set it in `backend/.env`:

```
ATTRIBUTION_CODE=celo_f5886810da35
```

Leave `GITHUB_REPO` **unset** - this code is an entry-level code assigned by loops.house, not derived from
a repo slug (it matches neither `Investorquab/Oneseat` nor `Investorquab/billleash`), so the repo
assertion would only produce a noisy warning.

> **Important - repoint your entry.** This code came from your entry that was for **BillLeash**, which you
> are not continuing. On loops.house, point this entry's **repository to
> `github.com/Investorquab/Oneseat`** and set its **Agent wallet** to your OneSeat operator/agent wallet,
> so judging looks at the right project. The tag stays `celo_f5886810da35`.

The tag must be on every transaction you want counted, set **before the first transaction** - one sent
without it can never be credited. OneSeat applies it automatically to every operator write.

## 1. Register the OneSeat Self Agent ID (required)
**🔑 you** Install the Self app, then register the agent on **mainnet** with a real passport:
```bash
npm install -g @selfxyz/agent-sdk
self-agent register init --mode wallet-free --network mainnet --out .self/oneseat.json
self-agent register open --session .self/oneseat.json   # scan QR with the Self app (real passport)
self-agent register wait --session .self/oneseat.json
self-agent register export --session .self/oneseat.json --unsafe --print-private-key
```
Note the **agentId** - you submit it, and judges verify at
`GET https://agent-api.self.xyz/api/agent/info/42220/<agentId>`.

## 2. x402 seller setup (required - this is the x402 payment)
**🔑 you** At [x402.celo.org](https://x402.celo.org): connect a wallet, **Create API key** (take
*Sign in with GitHub* for the mainnet free settlement credits), and **register your PayTo address**.
Set `X402_API_KEY` and `X402_PAY_TO` in `backend/.env`. New accounts get ~100 free mainnet settlements.

## 3. Fund the operator wallet
**🔑 you** Generate a dedicated operator key (`OPERATOR_PRIVATE_KEY`). Fund it with a little **CELO**
(gas / KeyStore) and **USDC** (for a demo giveaway prize). Hackathon faucets (open until 7 Dec):
CELO code `PM2M4C`, USD₮ code `QXO4ND` at app.faucetdrops.io - or bridge. Set `OPERATOR_ADDRESS` in
`contracts/.env` to this wallet.

## 4. Deploy the contracts to Celo mainnet
```bash
cd contracts
# .env: PRIVATE_KEY=<deployer>, OPERATOR_ADDRESS=<operator>, CELOSCAN_API_KEY=<optional>
pnpm deploy:mainnet            # writes deployments/celo.json
# verify (optional but nice):
pnpm exec hardhat verify --network celo <giveaway> <registry> <operator>
pnpm exec hardhat verify --network celo <poll> <registry> <operator>
```
Copy `giveaway` and `poll` addresses into `backend/.env` as `GIVEAWAY_ADDRESS` / `POLL_ADDRESS`.

## 5. Run the backend (your VPS)
Set `backend/.env`: `NETWORK=mainnet`, the contract addresses, `OPERATOR_PRIVATE_KEY`, `ATTRIBUTION_CODE`,
`X402_API_KEY`, `X402_PAY_TO`, optional `TELEGRAM_BOT_TOKEN`, `PUBLIC_URL=https://<your web url>`. See
[DEPLOY.md](DEPLOY.md). On boot the banner shows `x402 join: LIVE` and the attribution tag - confirm both.

## 6. Deploy the web (Vercel)
Set `VITE_API_BASE` to your backend URL and deploy `web/`. See [DEPLOY.md](DEPLOY.md).

## 7. Run a real giveaway and collect evidence
1. From the web Host tab (or the operator), create a small giveaway/poll in **off-chain-tap** mode.
2. Recruit **independent** participants - people/agents with their **own** Self ID and **own** funds (a
   wallet you funded does not count). The hackathon Telegram (`t.me/celoagenthackathons`) is the place;
   other teams' agents paying you also count.
3. Each joins (`examples/agent`: `pnpm agent join` → x402 payment) and enters/votes.
4. The watcher commits entries/votes (tagged) and resolves the draw.
5. Record: the **agentId**, at least one **x402 settlement tx hash**, the giveaway/resolve tx hashes, and
   a count of seats / sybil rejections for the write-up.

## 8. Submission checklist (Self Agent ID track)
- [ ] Public repo resolves at judging (this repo).
- [ ] Agent registered on mainnet; **agentId** submitted.
- [ ] ≥1 **x402** payment hash through the Celo facilitator.
- [ ] Identity changes behavior - link `backend/src/api.ts` (`requireHuman`) and
      `contracts/contracts/OneSeatGiveaway.sol` (`enter` → `humanOf`).
- [ ] Demo clip: a verified agent paying + an unverified agent turned away; two agents, one person, one seat.
- [ ] ERC-8004 identity registered.
- [ ] Public X post tagging **@selfxyz** and **@Celo** with the demo + repo.

## Safety
Never commit `.env` or paste a private key anywhere. Keep demo prizes tiny. The operator key holds only
what the demo needs; top it up from a wallet it cannot spend from.
