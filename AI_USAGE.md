# How AI was used to build OneSeat

OneSeat was built by one developer working with **Claude Code** (an AI coding agent) during the Agents Open for Business hackathon, from 2 December 2026. This file says plainly who did what, so judges and users can weigh the work.

Landing page: **https://one1seat.vercel.app**

## The split

**The developer decided:**

- the product: one verified human, one seat, for giveaways and polls, gated by Self Agent ID and metered over x402, and the Self Agent ID track as the target;
- the working rules: test before calling anything done, keep `private/` and secrets out of git, label our own wallets, never overstate;
- the design direction (light, editorial), names, the Telegram bot, the hosting (VPS for the API, Vercel for the web app);
- every account and every key: the Self passport registration, the operator and agent wallets, funding them, the x402 PayTo, the Loops House entry;
- every push and every deploy;
- every real mainnet payment, which the developer ran personally.

**Claude Code did, under those rules:**

- **Research and feasibility.** Read the Self Agent ID, x402 and attribution-tag docs and SDKs before building, and checked them against Celo mainnet. This found, for example, that the Self registry allows 10 agents per human, so one-seat-per-person has to be keyed on the human nullifier and not on the wallet.
- **Contracts.** Wrote `OneSeatGiveaway`, `OneSeatPoll` and `SelfGated` with their Hardhat tests (29).
- **Backend.** Wrote the Express API, the Self gate, the x402 paywall, the chain layer with the attribution tag, the event watcher, the Telegram bot, accounts and the SQLite store, with Vitest tests (49).
- **Web app.** Wrote the landing page, the sign-in-first app, the open demo with live checks, and the proof page.
- **Debugging live.** Traced the failing x402 payments to the PayTo being the buyer's own address (`audit.md` F-4), plus the RPC, replay-cache and log-range problems (F-5, F-6, F-8).
- **Proof tooling.** Wrote `npm run judge`, which checks the live deployment, Self's API and Celo mainnet from public endpoints, and gathered the on-chain evidence in `CLAIMS.md`.
- **Breaking it.** Ran the internal audit in `audit.md`, fixed what it found (including F-1, a second agent being charged twice), and re-ran the checks.
- **Docs.** Drafted the README, JUDGES.md, CLAIMS.md, this file and the deploy guides, and the demo-video pipeline.

## How the AI's work was checked

- Nothing counted as done without evidence: passing tests, a mainnet transaction, a live API response, or a Self registry read. The audit keeps its failures.
- CI runs the contract tests, the backend typecheck and tests, the web build and the agent typecheck on every push.
- Claims in the docs were checked against the code and against the chain. `npm run judge` re-checks them from public endpoints.
- The developer reviewed each milestone, tried the app, and set the direction.

## What AI did not do

- Never held keys of value. Private keys stayed in the developer's environment files, out of the repo, and were never printed.
- Never made a real mainnet payment. Every x402 settlement and every passport scan was the developer's or a participant's own.
- Never pushed or deployed without the developer.
- Never wrote anything about participants that the chain or Self's API does not show.
