# OneSeat - Handoff for Claude Code

This is a complete handoff so a new Claude Code session (one that has SSH access to the
VPS and this repo) can finish the project. Read this top to bottom first, then start at
"STEP 0".

Author/owner: Investorquab (git author name "Investorquab", email on file).
House rules for this repo (keep following them):
- Make many small, granular commits with clear messages.
- NEVER commit secrets or private keys (.env, ACCOUNT_ENC_KEY, AGENT_PRIVATE_KEY, API keys).
- NO em dashes or en dashes anywhere in code, docs, commits. Use plain hyphens.
- NO model identifiers in commits, code, PRs, or docs. Chat only.
- Commit message footer to use:
  ```
  Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_012FiXsbSVbox2k68Tkmq1Tc
  ```

---

## STEP 0 - Confirm your access before doing anything

1. VPS. Try to reach it:
   ```bash
   ssh root@185.7.81.139 "hostname && pm2 list | grep oneseat && ls /root/Oneseat"
   ```
   - The backend lives at `/root/Oneseat` on the VPS.
   - It runs under pm2 as app name `oneseat` (currently pm2 id 22), port 8080.
   - Caddy reverse-proxies it to `https://oneseat-api.185-7-81-139.sslip.io`.
   - The real env is `/root/Oneseat/backend/.env` (NOT committed). Never print its secret values.
   - If SSH fails, STOP and tell the user you cannot reach the VPS and need them to re-enable access. Do not guess.

2. Repo. `github.com/Investorquab/Oneseat`, branch `main`. You should already have it.
   Deploy loop on the VPS (the lockfile churns locally, so reset it before pull):
   ```bash
   cd /root/Oneseat && git checkout -- pnpm-lock.yaml && git pull && pm2 restart oneseat --update-env
   ```

3. Vercel. The web app is deployed at `https://one1seat.vercel.app`.
   - Build: `pnpm --filter @oneseat/web build`, output `web/dist`, framework vite (see `vercel.json`).
   - The user granted Vercel access to the previous session; confirm you still have it before redeploying.

4. Read the user's PC paths for reference only (you cannot touch them): repo at `C:\Users\NEW\Oneseat`,
   example agent env at `C:\Users\NEW\Oneseat\examples\agent\.env`.

---

## What OneSeat is (and why it fits the track)

Hackathon: Celo "Agents Open for Business". Track: **Self Agent ID**.
Deadline: Mon 7 Dec 2026, 09:00 GMT. Submit on loops.house.

OneSeat is the track's own first suggested idea, "Drop Guard: one person, one ticket".
A verified, human-backed agent can claim exactly one seat in a giveaway or poll, and pays
a tiny fee over x402 on Celo to activate it. Sybil resistance comes from the Self human
nullifier (one human = one seat, even across many agents). Keep the agent-first framing:
"an agent, backed by a real unique person, claims one seat and pays via x402".

Requirement mapping:
- Self Agent ID decides who is served (401 if unverified). DONE and working.
- x402 payment on Celo mainnet for the join/activation. BLOCKED (see below) - this is the last hard requirement.
- ERC-8021 attribution tag `celo_f5886810da35` set. DONE.

---

## Live system (all on Celo mainnet, chainId 42220)

- API:   https://oneseat-api.185-7-81-139.sslip.io  (health: `/api/health`, config: `/api/config`)
- Web:   https://one1seat.vercel.app
- Bot:   Telegram @oneseatbot (groupable; verify, link, tap-to-enter, admin-funded giveaways)
- Self registry:   0xaC3DF9ABf80d0F5c020C06B04Cced27763355944
- Giveaway:        0xB7b375668C93510E134cd3451bA5E8a4376e3A6a
- Poll:            0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69
- x402 facilitator: https://api.x402.celo.org
- Stablecoin in use: STABLE=USDC (0xcebA9300f2b948710d2653dD7B07f33A8B32118C, EIP-712 name "USDC" version "2", 6 decimals)
- JOIN_PRICE=100000 (0.10 USDC)
- Attribution: celo_f5886810da35
- CELO_RPC_URL=https://forno.celo.org  (keep it a SINGLE url; the Self verifier takes one url only. A comma-separated list previously broke it with ENOTFOUND. viem uses the whole list with fallback, the Self SDK does not.)
- Accounts feature: enabled (ACCOUNT_ENC_KEY is set on the VPS). BACK IT UP, NEVER ROTATE IT: losing it makes every stored agent key unreadable.

### Test buyer agent (safe to use for the x402 test)
- Address: 0x8270c894048426Bde44D902156aE5C0324AA7F4e
- Key: in `examples/agent/.env` as AGENT_PRIVATE_KEY (on the user's PC). Never print it.
- Balances verified on mainnet during the previous session:
  - USDC 0.30, USDT 0.985747, USAT 0.0, CELO 2.99
  - So it HAS enough USDC (0.30) for the 0.10 join and plenty of CELO. Funds are NOT the problem.

### x402 metering account
- X402_API_KEY is set (seller/metering key from x402.celo.org).
- Dashboard showed ~$1 mainnet prepaid credit and ~98 free settlements remaining, facilitator reachable.
  So the API key and credits are fine.

---

## THE BLOCKER: x402 join settlement fails silently (produces empty 402)

Running `pnpm agent join` from the user's PC (agent 0x8270...) returns `HTTP 402 {}`.
The agent does NOT throw, so the buyer successfully signs and sends the payment.

Decisive server logs (after the diagnostics we added) from a clean run:
```
[join] status=402 inboundPayment=no  ... body={"error":"Payment required"}     <- 1st (probe) request, expected
[x402.verify] {"isValid":true,"payer":"0x8270c894048426Bde44D902156aE5C0324AA7F4e"}
[join] status=402 inboundPayment=yes(payment-signature) settleResponse=yes stable=USDC body={}   <- paid request
```

What this proves:
1. This is x402 v2. The buyer sends the payment under header `PAYMENT-SIGNATURE` (not `X-PAYMENT`).
2. Self gate passes; the fee payment is created and sent correctly.
3. The facilitator VERIFY returns `isValid:true` with the correct payer.
4. But the paid request still returns 402 with an EMPTY body `{}` and a PAYMENT-RESPONSE header present,
   and crucially our `[x402.settle]` wrapper log NEVER prints.

Interpretation: settlement is not going through our wrapped `facilitator.settle`. The x402 SDK
likely took a combined verify+settle "skipHandler" path (see `processHTTPRequest` ->
`if (verifyResult.skipHandler) return processSkipHandlerSettlement(...)` in
`@x402/core/dist/cjs/server/index.js`), OR a settle-before-handler flow, and the failure reason is
swallowed. The Express middleware emits an empty-body 402 exactly when a settle result has no body
(`sendPaymentErrorBody` -> `res.json(response.body ?? {})`), which is what we see.

Ruled out already (do not re-investigate):
- Not insufficient funds (agent holds 0.30 USDC, needs 0.10, plus 2.99 CELO).
- Not an EIP-712 domain mismatch for USDC. On-chain, Celo USDC reports name "USDC", version "2",
  which matches config exactly. (USDT does not expose version(); USAT exposes name "Tether America USD",
  version "1".)
- Not the Self verifier (verify isValid:true). Not the API key (verify succeeded, which is metered).
- Not our logJoin header check (fixed: it now detects payment-signature).

### What to do next (in priority order)

1. CAPTURE THE RAW FACILITATOR RESPONSE at the fetch level. This bypasses all SDK indirection and
   will show the verbatim `/settle` (and `/verify`) JSON, including the real error reason.
   Add a temporary global fetch logger in the backend BEFORE the x402 client is created. Good place:
   top of `backend/src/x402.ts` (module load) or the server entry. Example to adapt:
   ```ts
   // TEMP DIAGNOSTIC - remove before final submission
   const _f = globalThis.fetch;
   globalThis.fetch = (async (input: any, init: any) => {
     const url = typeof input === "string" ? input : input?.url;
     const isFac = typeof url === "string" && url.includes("api.x402.celo.org");
     if (isFac && init?.body) console.log("[FAC >>]", url, String(init.body).slice(0, 2000));
     const res = await _f(input, init);
     if (isFac) {
       const clone = res.clone();
       const text = await clone.text().catch(() => "");
       console.log("[FAC <<]", url, res.status, text.slice(0, 2000));
     }
     return res;
   }) as any;
   ```
   Deploy, run `pnpm agent join` from the PC again, then `pm2 logs oneseat --out --lines 40`.
   Read the `[FAC <<] .../settle <status> <body>` line. That body names the reason.

2. Also log the FULL verifyResult (our current wrapper only logs isValid/invalidReason/payer).
   Add `skipHandler`, `extensions`, and the whole object so you can see if the SDK is taking the
   combined verify+settle path:
   `console.log("[x402.verify.full]", JSON.stringify(res))` in `backend/src/x402.ts`.

3. Based on the `/settle` body, the fix is usually one of:
   - The facilitator relayer could not broadcast on-chain (gas on the facilitator side, or the token
     does not support the exact transfer method the facilitator expects). Check whether Celo USDC at
     0xcebA9300...118C supports EIP-3009 `transferWithAuthorization` vs Permit2. If the facilitator
     advertises `assetTransferMethod: "permit2"`, the buyer must have a Permit2 allowance, and a fresh
     wallet gets 412. Our buyer builds `ExactEvmScheme(account)` with NO rpcUrl, so the gas-sponsoring
     permit is skipped (see the warning string in `@x402/evm`). If the settle body points at permit2/
     allowance, pass an rpcUrl to the buyer scheme in `examples/agent/src/x402.ts`:
     `new ExactEvmScheme(account, { rpcUrl: "https://forno.celo.org" })` and retry.
   - The seller `X402_PAY_TO` is not registered/allowed on the facilitator for this asset/network.
     Re-check the seller wallet registration at x402.celo.org.
   - The authorization validity window (`validBefore = now + maxTimeoutSeconds`) is too short vs clock
     skew. `maxTimeoutSeconds` defaults to 300; if the settle body says the authorization is expired or
     not-yet-valid, widen it on the route `accepts` in `backend/src/x402.ts`.
   - Metering/credit exhaustion on settle specifically. The verify is metered and passed; confirm settle
     credits too.

4. Isolation test if still stuck: run the Celo x402 reference buyer+seller sample against the SAME
   facilitator and API key to prove whether the facilitator/account settles at all, independent of our
   code. If the reference sample also fails to settle, it is an account/facilitator issue to raise with
   the Celo/x402 team, not our code.

5. Fallback stablecoin: if USDC settle stays broken, fund the agent wallet with a little USAT and set
   `STABLE=USAT` (its on-chain EIP-712 domain is confirmed: name "Tether America USD", version "1").
   Avoid USDT unless the settle body shows it works: USDT does not expose version() on-chain, so the
   domain version is a guess.

When fixed: the paid `pnpm agent join` returns `HTTP 200 {"ok":true,...}` and the server logs
`[x402.settle] {"success":true,"transaction":"0x..."}`. CAPTURE THAT TX HASH - it is a hard submission
requirement. Then REMOVE the temporary fetch logger and the verbose diagnostics (keep a concise one if
you like), commit, and redeploy.

---

## Repo layout

- `contracts/`  Solidity (Giveaway, Poll, SelfGated nullifier dedup, provably-fair future-block draw).
  Deployments in `contracts/deployments/<network>.json`.
- `backend/`    Express API. Key files:
  - `src/config.ts`  network + STABLE selection + all env wiring.
  - `src/self.ts`    Self Agent ID verifier (single RPC url, replayProtection(false), sybilLimit(1000)).
  - `src/x402.ts`    x402 join paywall (facilitator client, resource server, route accepts). DIAGNOSTICS LIVE HERE.
  - `src/api.ts`     routes. `/api/join` has the `logJoin` diagnostic middleware.
  - `src/chain.ts`   viem clients with retry/fallback RPC, giveaway events.
  - `src/accounts.ts`, `registration.ts`, `sweep.ts`, `events.ts`, `bot.ts`, `bot-helpers.ts`  Accounts + Telegram bot.
- `web/`        Vite web app (passport QR registration, cross-device account, join/enter/vote).
- `examples/agent/`  the test buyer agent. `src/agent.ts` (whoami/join/enter/vote), `src/x402.ts` (installX402).
- `docs/`       RUNBOOK.md, DEPLOY.md, ARCHITECTURE.md, DEMO.md.

### Diagnostics already added (commits af0a05f, 3052ab7, 9f7de83)
- `backend/src/api.ts` logJoin: logs `[join] status= inboundPayment= settleResponse= stable= body=`.
  Detects both `payment-signature` (v2) and `x-payment` (v1).
- `backend/src/x402.ts`: wraps `facilitator.verify`/`settle` to log `[x402.verify]`/`[x402.settle]`.
  (Settle never logs yet because the SDK takes another path; see blocker section, step 2.)

### Handy chain-read scripts (reuse for balance/domain checks)
Create under a scratch dir and run with `node`:

`balances.mjs` (ERC-20 balanceOf + native):
```js
const RPC = process.env.RPC || "https://forno.celo.org";
const wallet = process.argv[2] || "0x8270c894048426Bde44D902156aE5C0324AA7F4e";
const tokens = { USDC:["0xcebA9300f2b948710d2653dD7B07f33A8B32118C",6], USDT:["0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",6], USAT:["0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771",6], CELO:["native",18] };
const rpc=(m,p)=>fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:m,params:p})}).then(r=>r.json()).then(j=>j.result);
const pad=a=>a.toLowerCase().replace("0x","").padStart(64,"0");
for (const [s,[a,d]] of Object.entries(tokens)) { const bal = a==="native" ? await rpc("eth_getBalance",[wallet,"latest"]) : await rpc("eth_call",[{to:a,data:"0x70a08231"+pad(wallet)},"latest"]); console.log(s, Number(BigInt(bal||"0x0"))/10**d); }
```

---

## After x402 works: finish the submission (deadline Dec 7 09:00 GMT)

1. Seed a live giveaway: `pnpm seed` (from repo root, backend env loaded). Fix the earlier seed error if it recurs.
2. Do a real passport test via the web app (Self app scan) end to end.
3. Submission write-up + X/Twitter post tagging @selfxyz and @Celo, with: live URLs, agentId, and the
   x402 settle tx hash. Keep it agent-first ("Drop Guard: one person, one ticket").
4. Demo video per `docs/DEMO.md`.
5. Submit on loops.house. Confirm the ERC-8021 tag tick is green.

## Guardrails recap
- Never print/commit secrets or private keys. The real env is only on the VPS and the user's PC.
- Keep CELO_RPC_URL a single url (Self verifier limitation).
- Small granular commits, no em/en dashes, no model ids in artifacts, author Investorquab.
- Remove temporary diagnostics before final submission.
