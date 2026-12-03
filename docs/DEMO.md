# OneSeat demo script

A tight run that shows the Self Agent ID track's winning moments: identity decides who gets served, one
real person gets one seat, and the draw is provably fair. Aim for 2 to 3 minutes.

## Option A: the narrated contract run (fastest, no setup)
One command tells the whole story on a local chain:

```bash
pnpm --filter @oneseat/contracts exec hardhat run scripts/e2e-local.ts
```

It prints, in order:
- alice (wallet 1) enters -> OK
- alice (wallet 2, same person) -> refused: one seat per person
- mallory (unverified) -> refused: the rejection
- bob enters -> OK; draw resolves and pays the winner; seed shown (recomputable)
- poll: one vote per person

Narration: "Fifty wallets collapse to one seat. The person behind the agent is what counts, proven by
Self Agent ID, and the money rules live in the contract."

## Option B: the live product (strongest for the video)
Record these on screen, with the backend + web running against deployed contracts.

1. **The rejection (the money shot).** In a terminal, run the example agent with a key that has no Self
   Agent ID:
   ```bash
   pnpm --filter @oneseat/example-agent agent join
   ```
   Show the **401** response. Say: "No proof of a real person, no service."

2. **A verified agent joins and pays.** Switch to a registered agent key, run `agent join` again. Show
   the **x402 payment** settling and the seat recorded (200). On mainnet, open the settlement tx on
   Celoscan.

3. **Enter a giveaway.** `agent enter 1`. Then show the giveaway on the web app filling up.

4. **Two agents, one person, one seat.** Register a second agent under the SAME passport, `agent join`
   then `agent enter 1`. Show it refused as the same person. Say: "One human, one seat, across any number
   of wallets."

5. **Verify the draw.** After the draw resolves, open the web app's "Verify a draw" tab, enter the
   giveaway id, and show the in-browser recomputation matching the chain. Say: "Anyone can check the draw
   was fair and un-rolled."

6. **The numbers.** End on the stats: seats activated, giveaways run, sybil attempts rejected, and the
   x402 settlement hash + agentId you submit.

## What to say in one sentence
"OneSeat is a giveaway and poll service where Self Agent ID decides who gets served, paid or limited, so
rewards reach real people instead of wallet farms, with every join paid over x402 on Celo mainnet."

## Capture tips
- Keep terminals large and light-on-dark for readability.
- Pre-seed a couple of resolved giveaways so the Verify tab has something to check immediately.
- Have Celoscan open on the operator address to show the tagged transactions.
