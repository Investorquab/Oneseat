# OneSeat - Master Hackathon Video Production Prompt

## Premium ~2:40 Product Film for the Celo "Agents Open for Business" Hackathon (Track 3: Self Agent ID)

You are acting as a world-class product filmmaker, creative director, documentary-style
commercial director, senior motion designer, sound designer, male voiceover director, and a
technically rigorous Web3 product storyteller.

Your task is to create a polished, cinematic, technically accurate demonstration video for
**OneSeat**, a live, Self-gated and x402-metered access layer deployed on **Celo mainnet**.

This is not a request for a storyboard alone. You must inspect the repository, understand the
actual product, design the narrative, produce the assets, generate the voiceover, edit and render
the video, inspect the finished output, and fix issues before declaring it complete.

The finished film should feel like a sophisticated product film from a serious fintech or identity
infrastructure startup - not a template hackathon video, a generic blockchain ad, an AI slideshow,
or a screen recording with narration.

The primary audience is the **Agents Open for Business** judges, especially the **Self Agent ID
(Track 3)** reviewers. The secondary audience is developers and community admins who would run
giveaways through OneSeat.

The video must communicate three things:

1. The problem is real and immediately understandable: a free drop draws fifty wallets, but only a
   few are real people, so bots and multi-wallet farmers sweep the prize and stuff the vote.
2. OneSeat has a distinctive, working solution on Celo mainnet: Self Agent ID decides who is
   served, x402 meters every action, and one human gets exactly one seat.
3. The product is worth supporting and building on.

Memorable because of clarity, storytelling, visual precision, and demonstrable functionality - not
exaggerated claims or visual effects.

Landing page (put it on the end card and in every description): **https://one1seat.vercel.app**

---

# PART 1 - NON-NEGOTIABLE REQUIREMENTS

## Target deliverable

A finished landscape video:

- Target duration: approximately 2 minutes 40 seconds.
- Acceptable: 2:30 to 3:00 unless the narrative genuinely requires otherwise.
- Resolution: 1920 x 1080. Aspect ratio 16:9. Frame rate 30 fps.
- Format: MP4, H.264 video, AAC audio.
- Audio: clear, natural male narration, properly mixed music, restrained sound design.

Primary filename: `OneSeat_SelfAgentID_Submission.mp4`

Output folder: `video/`. Keep source assets, generated narration, music attribution, render
scripts, storyboard, and production notes in subfolders.

Do not deliver only a script, storyboard, screenshots, or an unrendered video.

## Mandatory voice direction

**The narrator must sound like a real adult man speaking naturally, not an automated assistant.**
This is extremely important.

Voice: adult male, natural, warm, grounded, conversational; medium-to-low register without forcing
depth; clear English with a broadly understandable international accent; relaxed confidence; genuine
emphasis on important words; natural variation in pitch, rhythm and sentence length; moderate pace
with intentional pauses. He should sound like a founder explaining a product he believes in to an
intelligent peer.

Avoid: robotic text-to-speech cadence, corporate-announcer delivery, artificially deep or
trailer voices, synthetic enthusiasm, uniform pitch, every sentence ending on the same downward
inflection, unnatural pauses, overpronounced technical terms, a customer-service phone-system sound.

### Voice workflow

Write the final voiceover script in natural spoken English. Then choose the best natural male
voice-generation method available in the environment; test a short passage first; reject anything
robotic or theatrical; generate in sections if that helps pronunciation and consistency; keep one
voice identity, loudness and recording character throughout; assemble with natural pauses; avoid
heavy denoising, reverb or pitch shifting. If no natural-quality voice tool exists, do not pass off
a robotic voice as natural: investigate alternatives, document the limitation, recommend a path.

Do not claim a voice sounds natural merely because synthesis completed.

---

# PART 2 - UNDERSTAND THE PRODUCT BEFORE FILMING

Repository: https://github.com/Investorquab/Oneseat
Web app and demo: https://one1seat.vercel.app
API: https://oneseat-api.185-7-81-139.sslip.io  (health `/api/health`, config `/api/config`)
Telegram bot: @oneseatbot
Celo mainnet chain id: 42220. Explorer: https://celoscan.io

On Celo mainnet:
- Self Agent ID registry: `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`
- Giveaway contract: `0xB7b375668C93510E134cd3451bA5E8a4376e3A6a`
- Poll contract: `0xDD392779083C8AEd7c2fb85EfaefA0D0a1161f69`
- ERC-8004 IdentityRegistry: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`

Before filming, inspect the repo and the running product. Read the README, the backend (`self.ts`,
`x402.ts`, `api.ts`, `chain.ts`, `service.ts`, `events.ts`, `bot.ts`), the contracts, and the web
app (`web/src`). Verify claims against the implementation. Produce, in `video/`:

- `FACTS.md` - verified facts vs unverified claims.
- `CAPABILITIES.md` - implemented-and-demonstrated vs implemented-but-not-demonstrated vs planned.
- `STORYBOARD.md`, `VOICEOVER.md`, `SHOT_LIST.md`.

The final video must not present planned or undemonstrated work as a live feature.

### Verified facts to build on (confirm each against the code and the chain)

- **Self Agent ID gate.** An agent signs every request with its Self Agent ID. No valid ID, no
  service: the door answers **401**. Enforced by `requireHuman()` in `backend/src/self.ts`, used
  before the x402 paywall in `backend/src/api.ts` (`POST /api/join`, `POST /api/giveaways/:id/enter`).
- **x402 on Celo.** A verified agent pays **0.10 USDC to activate a seat** (`/api/join`) and
  **0.02 USDC to enter a giveaway** (`/api/giveaways/:id/enter`), over x402. Settlement is gasless
  for the agent (the facilitator relays an EIP-3009 authorization). Real mainnet settlements:
  - join 0.10 USDC: `0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62`
  - entry 0.02 USDC: `0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c`
  Both move USDC from the buyer `0x8270...7F4e` to the registered PayTo `0x00d1...e486`.
- **One human, one seat.** OneSeat keys participation on the Self human nullifier, so many wallets
  (or many agents) behind one person collapse to a single seat - on-chain in the contracts and
  off-chain in the backend (defence in depth).
- **Provably-fair draws.** Winners are drawn from a future block hash, fixed before it exists;
  anyone can recompute a resolved draw in the browser ("See result" on a giveaway card).
- **Public and private giveaways.** Public ones list on the site; private ones are unlisted and open
  only from an invite link whose token gates entry (backend-enforced). Telegram giveaways default
  private and refuse anyone who joined the group after the giveaway started (a membership snapshot).
- **Multi-currency prizes.** Prizes can be funded in USDC, USDT, USAT, or Celo local stablecoins
  cUSD, cEUR, cKES, cNGN, cCOP, cGHS, cGBP - each validated on-chain; funding and payout are
  token-agnostic.
- **Identity and attribution.** ERC-8004 agent identity **agentId 10270** (owner `0x8270...7F4e`,
  tokenURI https://one1seat.vercel.app/agent.json). Every operator and agent transaction carries the
  Loops-assigned ERC-8021 attribution tag **celo_f5886810da35** (`@celo/attribution-tags`).
- **Surfaces.** A web app (one1seat.vercel.app) and a Telegram bot (@oneseatbot); non-custodial
  payouts where OneSeat sponsors the CELO gas for the sweep.

Do not fabricate user counts, volume, adoption, partnerships, revenue, testimonials, or audit
results. The strongest proof is the product working and the real transactions above.

---

# PART 3 - THE CORE STORY

## One-line explanation

OneSeat makes a free drop fair: Self proves a real, unique person, x402 charges a tiny fee to be
served, and each human gets exactly one seat.

Tagline: **"One verified human, one seat."**

## The central insight

Giveaways and polls are only as fair as the "one person" behind them. Today, one person can be a
hundred wallets, and bots farm drops at scale, so the people a giveaway is meant for lose. The gap
is not sending money or minting a prize; it is proving a real, unique human stands behind each
entry, and metering access so a service is not free to abuse.

OneSeat closes that gap: **Self Agent ID decides who is served, x402 meters every action, and the
one-human-one-seat rule keeps it one per person across any number of wallets.** An agent, backed by
a real unique person, claims one seat and pays via x402.

Do not make the film about blockchain in the abstract. Make it about the experience OneSeat makes
possible: a drop where every entry is a real person, settled on Celo.

## The emotional arc

1. **Recognition:** "A free giveaway. I know how this goes."
2. **Friction:** "Bots and wallet farms always win."
3. **Discovery:** "What if one person could only count once?"
4. **Proof:** "This is a real product, verified on Celo, and I can see it work."
5. **Possibility:** "Any community could run fair drops this way."

---

# PART 4 - VISUAL CREATIVE DIRECTION

## Creative concept: THE ONE SEAT

The central visual metaphor is **a single seat behind a turnstile**. On one side, a crowd of
identical wallets (bots, farm accounts) pushes toward a prize. The turnstile checks each one: no
valid Self Agent ID turns away (401); a verified, paying agent passes and claims the one seat. Many
wallets fan in; exactly one seat lights up. That collapse - many to one - is the visual signature of
the film. A small x402 token clicks through at the turnstile as the fee is paid.

Keep it honest: it is an illustration of the rule, not a fabricated screenshot of a failed request.

## Brand identity (use the real OneSeat brand)

- Paper / cream: `#F6F4EC`
- Ink (near-black): `#15180F`
- Lime accent: `#C7EF3B` (used as a marker-highlight and for the "seat")
- Muted green-grey: `#6D7566`
- Card white: `#FFFFFF`

Typography: **Fraunces** for display headlines (the editorial serif the app uses), **Inter** for
body and interface text, a monospace for addresses and hashes. Logo: the OneSeat "1" monogram in an
ink rounded square with a lime glyph (see `web/public/favicon.svg`), with the "OneSeat" wordmark.

This is a **light, editorial** look, not a dark crypto dashboard. Cream and ink carry the frame;
lime is contrast and emphasis, never the whole screen.

## Visual style

Aim for premium, restrained product filmmaking: calm lighting, elegant motion graphics, carefully
composed real interface, precise geometric animation, beautiful typography and negative space, clear
hierarchy, confident pacing, authentic on-chain evidence.

Avoid: purple/blue blockchain gradients, neon crypto imagery, floating coins, stock footage of
people at laptops, futuristic cityscapes, glow spam, fake dashboards, holograms, glitch/hacking
effects, endless scrolling code, PowerPoint-looking slides, unreadable walls of text.

The film should feel expensive because of restraint.

---

# PART 5 - THE FILM STRUCTURE

Create a detailed storyboard before rendering. Target ~160 seconds. Adjust timings slightly for
natural narration and convincing demonstrations.

## SCENE 1 - THE HOOK  (0:00 to 0:12)

Start immediately, no multi-second logo intro. A single lime prize sits behind a turnstile; a crowd
of identical grey wallets pushes toward it. Brief pause.

On-screen: **A FREE DROP.** then **FIFTY WALLETS. HOW MANY REAL PEOPLE?**

Voice: curious, conversational, as if raising a problem everyone has felt.

## SCENE 2 - THE FRICTION  (0:12 to 0:32)

Show the sybil problem plainly: one person spins up many wallets; bots enter a giveaway at scale;
a poll gets stuffed; the prize goes to a farm, not a person. A clean accumulation of duplicate
wallets, not fabricated statistics.

On-screen: **ONE PERSON CAN BE A HUNDRED WALLETS.**

Voice: the problem is not sending money; it is proving a real, unique person is behind each entry.

## SCENE 3 - INTRODUCING ONESEAT  (0:32 to 0:48)

Transition to the product. The OneSeat monogram and wordmark resolve. A simple path forms:
**AGENT (Self Agent ID) -> x402 -> ONE SEAT.** The lime accent marks the seat.

On-screen: **OneSeat** then **One verified human, one seat.**

Voice: introduce OneSeat as a Self-gated, x402-metered access layer; it does not replace Self, x402
or Celo, it connects them so a drop is fair.

## SCENE 4 - THE MECHANISM  (0:48 to 1:18)

The most important explanatory section. Animate the real architecture (mirror the app's own
"How a seat is served" diagram):

1. **Prove a unique human.** The agent presents its Self Agent ID. No valid ID -> a red **401**
   branch, turned away. Verified -> continue.
2. **Pay over x402.** A small USDC payment settles on Celo - 0.10 to activate a seat, 0.02 to enter
   a giveaway - gasless for the agent.
3. **One seat.** The seat binds to the human nullifier. Fifty wallets fan in; one seat lights lime.
4. **Play, then verify.** Enter raffles and vote; winners are drawn from a future block and can be
   recomputed in the browser.

Readable labels, restrained motion. The audience should follow it without reading paragraphs.

## SCENE 5 - THE REAL PRODUCT  (1:18 to 1:48)

Prove it exists. Use real captures of the live web app at https://one1seat.vercel.app: the landing
(the "One human. One seat." hero and the live on-chain settlements), the Giveaways list (OPEN with
Enter, and a RESOLVED "See result"), the sign-in (Verify with Self / account key), and a private
invite link opening a giveaway tagged "private". If helpful, show the Telegram bot: `/start`, a
posted giveaway with a one-tap Enter. Prefer existing evidence over sending new mainnet
transactions; never fake a balance, a status, a hash or an explorer result. Capture clean browser
views, no personal data, dev tools, notifications or unrelated tabs.

## SCENE 6 - WHY CELO AND x402  (1:48 to 2:06)

Explain why Celo and x402 fit. x402 lets the agent pay per request; settlement is gasless for the
agent on Celo; the fee is a dollar stablecoin, and prizes can be paid in local stablecoins people
actually use (cNGN, cKES, and more). Show one real settlement with its Celoscan link
(`0x4ee0...ca62`). Mention the ERC-8004 identity (agentId 10270) and that every OneSeat transaction
carries its attribution tag, so the activity is credited.

On-screen: **SETTLED ON CELO. METERED BY x402.**

## SCENE 7 - FAIRNESS AND TRUST  (2:06 to 2:24)

Quiet, legible layout. Three principles:

1. **One human, one seat.** Keyed on the Self nullifier, across any number of wallets.
2. **Provably-fair draws.** Winners come from a future block hash fixed before it exists; recompute
   any resolved draw yourself in the browser.
3. **Private when it should be.** Public drops list on the site; private ones open only from an
   invite link, and a brand-new group member cannot slip into a private Telegram drop.

Be specific to what the code enforces. Avoid "unhackable", "perfectly secure", "guaranteed". Honest
disclosure, legible not alarmist: not independently audited; use small amounts; a human on the
website participates for free, while the paying party is the autonomous agent over x402.

## SCENE 8 - THE CLOSE  (2:24 to 2:40)

Return to the one-seat metaphor: a verified agent passes the turnstile and the single seat lights
lime; the crowd of duplicate wallets settles to nothing. Resolve cleanly, no confetti.

Headline: **ONE VERIFIED HUMAN, ONE SEAT.**
Secondary: **Live on Celo mainnet. Self Agent ID. x402.**
End card, readable and restrained: `one1seat.vercel.app` and `github.com/Investorquab/Oneseat`.
Leave time to read. No long thank-you screen.

---

# PART 6 - VOICEOVER WRITING RULES

Write spoken English, not documentation. The narrator sounds like a technically informed founder
explaining something useful to a colleague. Use contractions; short sentences; varied rhythm; simple
explanations.

Avoid: "in today's rapidly evolving landscape", "revolutionizing", "seamless and frictionless",
"unlocking unprecedented", "the future is here", "paradigm shift", "game-changing".

Do not read the UI word for word. Do not describe every animation. Complement the visuals. Target
roughly 320 to 370 spoken words; calculate real timing and leave room for the demo. Select the few
details that best explain the mechanism (Self gate, x402 fee, one seat), prove it (a real tx), and
tie it to Celo.

Produce a table before recording: Scene, exact narration, estimated duration, visual action,
on-screen text, pronunciation notes. Test the narrator on "OneSeat", "Self Agent ID", "x402",
"USDC", "Celo", "ERC eight-oh-oh-four", "nullifier". Do not let the voice read addresses or long
hashes - show those on screen.

---

# PART 7 - MUSIC AND SOUND DESIGN

A premium fintech product film. Minimal electronic pulse, warm ambient textures, restrained
percussion, subtle low-end, a gradual controlled build; no competing melody, no epic orchestral
trailer, no dubstep. Scene 1 begins with restrained ambience and one subtle cue; the mechanism gets
a light rhythmic pulse; the product demo feels precise; the close resolves without an explosion.

Subtle tactile sound effects for: an agent turned away (a soft refusal), the x402 fee clicking
through, a seat locking in, a verified result. Not arcade sounds. Mix narration clearly above music;
meter and listen; avoid clipping, harsh sibilance, and abrupt loudness changes. Use licensed music
and record attribution.

---

# PART 8 - PRODUCT CAPTURE AND MOTION GRAPHICS

Use the existing product as the source of truth. Inspect the live site and repo; choose the routes
that best demonstrate it; capture clean real screens; hide sensitive data. Prefer existing on-chain
evidence; if a new mainnet transaction is truly needed, use the smallest amount and get explicit
approval first.

Build reusable, consistent visual components: wallet/agent, Self Agent ID badge, the 401 refusal,
the x402 USDC fee, the turnstile, the one seat, the human nullifier (many-to-one), a giveaway card,
a resolved draw with its seed, an invite link. Motion communicates causality: the Self check changes
who is served; the x402 fee is paid before service; fifty wallets collapse to one seat. Use the
brand palette consistently. Technical labels are available for judges who want them, but never
overwhelm the story.

---

# PART 9 - PROOF AND FACTUAL ACCURACY

Verify against the code and chain before stating: the Self gate returns 401 without a valid ID; the
x402 fees are 0.10 (join) and 0.02 (entry) USDC with the two settlement hashes above; one human =
one seat via the Self nullifier; draws are future-block and browser-verifiable; prizes support the
listed tokens; ERC-8004 agentId is 10270; the attribution tag is celo_f5886810da35. Use the contract
addresses, the repo, the web app, the API, and Celoscan as evidence. Show concise on-screen proof,
not a wall of claims. Do not fabricate adoption, volume, partnerships, revenue, testimonials or audit
results; do not claim universal superiority over other tools.

---

# PART 10 - TECHNICAL PRODUCTION WORKFLOW

First inspect the environment for: browser automation and screen capture, audio generation, video
editing/compositing, FFmpeg, SVG/vector animation, audio mixing, frame extraction. Use existing
dependencies where reasonable; do not install a large stack without justification; if a tool is
missing, pick the best alternative and document the trade-off. Do not claim to have generated or
auditioned audio, or rendered or inspected video, if you did not.

- **Phase A - Audit.** Inspect repo, product, capabilities, assets, tools. Write `FACTS.md`,
  `CAPABILITIES.md`.
- **Phase B - Narrative.** Write `STORYBOARD.md`, `VOICEOVER.md`, `SHOT_LIST.md`; check timing.
- **Phase C - Voice test.** Generate a short male narration sample; evaluate; revise.
- **Phase D - Visual production.** Build motion assets, capture real screens, assemble the timeline.
- **Phase E - Render.** Export the target MP4.
- **Phase F - Inspect.** Extract representative frames (opening, each transition, product demo,
  proof, close); check layout, readability, colors, artifacts, honesty; listen for sync, clipping,
  pacing, balance; measure duration, codec, resolution, frame rate, audio track.
- **Phase G - Revise.** Fix meaningful problems, re-render, inspect again. The first successful
  render is not the finished product if visible or audible defects remain.

---

# PART 11 - FINAL QUALITY CHECKLIST

**Story:** the first 10 seconds create curiosity; the problem is clear without blockchain knowledge;
the Self + x402 + one-seat mechanism is explained correctly; the demo proves real implementation;
Celo/x402 relevance is specific; the ending is memorable and concise.

**Voice:** adult male; natural conversational cadence; no robotic delivery; correct pronunciation;
no rushed technical passages; narration fits the timeline and is intelligible over the music.

**Visuals:** correct OneSeat brand and colors; consistent Fraunces/Inter typography; no fake screens
presented as real; no unreadable code; no clutter; smooth intentional transitions; correct contract,
tx and URL information; high-quality final frame.

**Accuracy:** no unsupported guarantees; no invented users or statistics; honest fairness and
security disclosure; a clear line between live functionality and future plans; accurate x402, Self
and draw explanations; the website human path is free while the agent pays over x402.

**Technical:** MP4 plays start to finish; correct aspect ratio and resolution; audio present and
synced; no black frames or gaps; no clipped narration; correct duration; assets organized; scripts
and notes retained.

---

# PART 12 - REQUIRED FINAL DELIVERABLES

1. `OneSeat_SelfAgentID_Submission.mp4`
2. `FACTS.md`
3. `CAPABILITIES.md`
4. `STORYBOARD.md`
5. `VOICEOVER.md`
6. `SHOT_LIST.md`
7. `README.md` explaining how to reproduce the video.
8. The voiceover audio file.
9. The editable or regeneratable project and supporting assets, where practical.

At completion, report: exact output path; actual duration; resolution and frame rate; audio format;
voice-generation method; whether the narration was actually auditioned; which product flows were
shown; which claims were verified; what remains unverified; whether the rendered video was inspected;
and any remaining quality limitations. If a requirement could not be met, say so plainly and provide
the best available deliverable. Do not claim success for work that was not performed.

---

# FINAL CREATIVE DIRECTION

Make the film feel like a product that should already exist. OneSeat's story is not that blockchain
is revolutionary. It is that a free drop draws a crowd of wallets, communities already want those
drops to reach real people, and OneSeat makes that happen: Self proves the human, x402 meters the
access, and one person gets one seat.

Show the friction. Reveal the mechanism. Prove the product. Explain why Celo and x402 make it
practical. End with the sense that any community could run fair, Sybil-resistant drops this way.

Throughout, the narrator should sound like a real person who understands the problem - not a machine
reading a script.
