import express, { type Request, type Response, type NextFunction } from "express";
import { config } from "./config.js";
import { rawBodyJson, requireHuman, agentOf } from "./self.js";
import { joinPaymentMiddleware, entryPaymentMiddleware, settlementTx } from "./x402.js";
import * as service from "./service.js";
import {
  accountsEnabled,
  accountOf,
  createTelegramLinkCode,
  hasAccountKey,
  publicProfile,
  requireAccount,
  setPayout,
} from "./accounts.js";
import { createRegistrationManager, type RegistrationManager } from "./registration.js";
import { sweepAccount, type SweepChain } from "./sweep.js";
import { liveSweepChain } from "./chain.js";

function cors(_req: Request, res: Response, next: NextFunction) {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (_req.method === "OPTIONS") return res.sendStatus(204);
  next();
}

const acting = (req: Request): service.ActingAgent => {
  const a = agentOf(req);
  return { nullifier: a.nullifier, address: a.address as `0x${string}`, agentId: a.agentId };
};

/** The private-giveaway join token, from the share link: header `x-oneseat-join-token` or `?t=`. */
const joinTokenOf = (req: Request): string | undefined =>
  (req.header("x-oneseat-join-token") || (typeof req.query.t === "string" ? req.query.t : "")) || undefined;

export interface AppOptions {
  /** Injected in tests; defaults to the live Self registration flow. */
  registration?: RegistrationManager;
  /** Injected in tests; defaults to the live chain. */
  sweepChain?: SweepChain;
  /** Injected in tests to simulate a verified human; defaults to the live Self Agent ID gate. */
  requireHuman?: typeof requireHuman;
}

export function createApp(opts: AppOptions = {}) {
  const app = express();
  // The Self Agent ID gate (overridable in tests). Live: verifier.auth() → 401 if not human-backed.
  const gate = opts.requireHuman ?? requireHuman;
  app.use(cors);
  app.use(rawBodyJson()); // parses JSON and preserves the raw body for Self signature checks

  // ---- public config / reads ----
  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.get("/api/config", (_req, res) => {
    res.json({
      network: config.network,
      chainId: config.chainId,
      registry: config.selfRegistry,
      giveaway: config.giveawayAddress ?? null,
      poll: config.pollAddress ?? null,
      joinPrice: config.joinPrice,
      entryPrice: config.entryPrice,
      usdc: config.usdc,
      // All stablecoins known on this network (by symbol), so the web app can label and format a prize
      // funded in any of them (prizes are decoupled from the USDC join token).
      stables: config.stables,
      // Every token a giveaway prize can be funded in (dollar stables + Celo locals), for the host picker.
      tokens: config.tokens,
      publicUrl: config.publicUrl,
      accounts: accountsEnabled(),
    });
  });

  app.get("/api/stats", (_req, res) => res.json(service.stats()));

  // Public proof feed: headline counts + the recent accept/reject decisions (privacy-safe).
  app.get("/api/proof", (_req, res) => res.json(service.proof()));

  // Per-giveaway fairness report: served vs turned away, plus the draw proof.
  app.get("/api/giveaways/:id/proof", async (req, res) => {
    try {
      res.json(await service.giveawayProof(Number(req.params.id)));
    } catch (e) {
      res.status(404).json({ error: "giveaway not found" });
    }
  });

  app.get("/api/giveaways/:id", async (req, res) => {
    try {
      res.json(await service.giveawayView(Number(req.params.id)));
    } catch (e) {
      res.status(404).json({ error: "giveaway not found" });
    }
  });

  app.get("/api/polls/:id", async (req, res) => {
    try {
      res.json(await service.pollView(Number(req.params.id)));
    } catch (e) {
      res.status(404).json({ error: "poll not found" });
    }
  });

  // ---- JOIN: Self gate -> x402 payment -> record seat ----
  // Unverified agents never reach the paywall (401). Verified-but-unpaid get 402. Verified+paid: a seat.
  // Diagnostic: the x402 v2 buyer sends its payment under PAYMENT-SIGNATURE (v1 used X-PAYMENT), and the
  // facilitator settlement is echoed under PAYMENT-RESPONSE. We log all of them, plus the 402 error body,
  // so a failed verify/settle shows its real reason (the reason rides in the JSON body as { error }).
  // Record every gate decision (served / turned away / payment required / refused) for the public proof
  // feed. Mounted FIRST on each gated route so its response-finish hook captures the final status even when
  // the Self gate short-circuits with 401. The subject identity is read at finish time, after requireHuman()
  // (agent path) or requireAccount() (web path) has attached it to the request. This is what lets the
  // /proof page show, with receipts, that OneSeat turns unverified callers away and serves verified humans.
  const recordDecision =
    (action: "join" | "enter" | "vote") => (req: Request, res: Response, next: NextFunction) => {
      const origJson = res.json.bind(res);
      let reason: string | undefined;
      (res as unknown as { json: Response["json"] }).json = (body: unknown) => {
        try {
          const b = body as { reason?: unknown; error?: unknown };
          const r = b?.reason ?? b?.error;
          if (typeof r === "string") reason = r;
        } catch {
          /* ignore */
        }
        return origJson(body as never);
      };
      res.on("finish", () => {
        const status = res.statusCode;
        const outcome =
          status === 401 ? "turned_away" : status === 402 ? "payment_required" : status < 400 ? "served" : "refused";
        const agent = (req as unknown as { agent?: { address?: string; agentId?: unknown; nullifier?: unknown } }).agent;
        const account = (req as unknown as {
          account?: { agentAddress?: string; agentId?: string; nullifier?: string };
        }).account;
        const idParam = Number(req.params?.id);
        service.logDecision({
          action,
          itemId: Number.isInteger(idParam) ? idParam : null,
          outcome,
          status,
          channel: hasAccountKey(req) ? "web" : "agent",
          nullifier: agent?.nullifier != null ? String(agent.nullifier) : account?.nullifier ?? null,
          address: agent?.address ?? account?.agentAddress ?? null,
          agentId: agent?.agentId != null ? String(agent.agentId) : account?.agentId ?? null,
          tx: settlementTx(res) ?? null,
          reason: reason ? reason.slice(0, 80) : null,
        });
      });
      next();
    };

  const logJoin = (req: Request, res: Response, next: NextFunction) => {
    const payHeader =
      req.header("payment-signature") ||
      req.header("x-payment") ||
      req.header("payment") ||
      "";
    const origJson = res.json.bind(res);
    let bodySnippet = "";
    (res as unknown as { json: Response["json"] }).json = (body: unknown) => {
      try {
        bodySnippet = JSON.stringify(body);
      } catch {
        bodySnippet = String(body);
      }
      return origJson(body as never);
    };
    res.on("finish", () => {
      const settle = Boolean(res.getHeader("payment-response") || res.getHeader("x-payment-response"));
      console.log(
        `[join] status=${res.statusCode} inboundPayment=${payHeader ? "yes(" + (req.header("payment-signature") ? "payment-signature" : "x-payment") + ")" : "no"} settleResponse=${settle ? "yes" : "no"} stable=${config.usdc.name} body=${bodySnippet.slice(0, 400)}`
      );
    });
    next();
  };
  // One seat per human, one charge per seat. A human who already holds a seat (from this agent or any other
  // agent behind the same passport) gets that seat back BEFORE the x402 paywall, so they are never asked to
  // pay again. Without this the paywall ran first and a second agent of the same person paid a second fee.
  const seatAlreadyHeld = (req: Request, res: Response, next: NextFunction) => {
    const nullifier = acting(req).nullifier;
    const seat = service.seatOf(nullifier);
    if (!seat) return next();
    res.json({ ok: true, alreadyHadSeat: true, charged: false, seat });
  };
  app.post("/api/join", recordDecision("join"), logJoin, gate(), seatAlreadyHeld, joinPaymentMiddleware(), (req: Request, res: Response) => {
    const agent = acting(req);
    const { seat, alreadyHadSeat } = service.activateSeat(agent, settlementTx(res));
    // The exact x402 flow settles AFTER this handler, so the tx is not on the response yet; backfill the
    // seat once the PAYMENT-RESPONSE header is set (on success). settlementTx reads undefined here.
    res.on("finish", () => {
      const tx = settlementTx(res);
      if (tx) service.recordJoinTx(agent.nullifier, tx);
    });
    res.json({ ok: true, alreadyHadSeat, seat });
  });

  // ---- check your own seat (verified) ----
  app.post("/api/seat", gate(), (req, res) => {
    const agent = acting(req);
    res.json({ nullifier: agent.nullifier, hasSeat: service.hasSeat(agent.nullifier) });
  });

  // ---- enter a giveaway (verified; must hold a seat) ----
  // OneSeat Accounts authenticate with their account key instead of a Self signature; requests that
  // carry one are handled by the account route, everything else falls through to the agent route.
  app.post("/api/giveaways/:id/enter", recordDecision("enter"), accountRoute, requireAccount(), async (req, res) => {
    const r = await safe(() =>
      service.enterGiveaway(Number(req.params.id), service.actingFromAccount(accountOf(req)), {
        requireSeat: false,
        joinToken: joinTokenOf(req),
      })
    );
    res.status(r.ok ? 200 : 400).json(r);
  });
  // Agents (Self-signed) pay a small x402 fee to enter. The paywall sits after the Self gate, so an
  // unverified agent is turned away with 401 before any fee, and the fee settles only when the entry
  // succeeds (a failed entry returns >= 400 and the middleware cancels settlement). The account-key web
  // path above stays free.
  // The per-person limit, shown before any payment: if this human already entered (from any of their
  // agents), refuse with 409 before the paywall, so a second agent of the same person is not asked to pay.
  const entryAlreadyUsed = (req: Request, res: Response, next: NextFunction) => {
    const id = Number(req.params.id);
    if (Number.isInteger(id) && service.hasEntered(id, acting(req).nullifier)) {
      return res.status(409).json({ ok: false, reason: "already_entered", limit: "one entry per human" });
    }
    next();
  };
  app.post("/api/giveaways/:id/enter", gate(), entryAlreadyUsed, entryPaymentMiddleware(), async (req, res) => {
    const r = await service.enterGiveaway(Number(req.params.id), acting(req), { joinToken: joinTokenOf(req) });
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---- host sets a giveaway public/private (signed by the on-chain host) ----
  app.post("/api/giveaways/:id/meta", async (req, res) => {
    const b = (req.body ?? {}) as { visibility?: string; title?: string; description?: string; address?: string; signature?: string };
    const visibility = b.visibility === "private" ? "private" : "public";
    if (!b.address || !b.signature) return res.status(400).json({ ok: false, reason: "address_and_signature_required" });
    const r = await safe(() =>
      service.setGiveawayVisibility({
        id: Number(req.params.id),
        address: b.address as `0x${string}`,
        signature: b.signature as `0x${string}`,
        title: b.title,
        description: b.description,
        visibility,
      })
    );
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---- host sets a poll's question + option labels (signed by the on-chain host) ----
  app.post("/api/polls/:id/meta", async (req, res) => {
    const b = (req.body ?? {}) as { question?: string; options?: unknown; address?: string; signature?: string };
    if (!b.address || !b.signature || !Array.isArray(b.options)) {
      return res.status(400).json({ ok: false, reason: "address_signature_options_required" });
    }
    const r = await safe(() =>
      service.setPollMetaSigned({
        id: Number(req.params.id),
        address: b.address as `0x${string}`,
        signature: b.signature as `0x${string}`,
        question: String(b.question ?? ""),
        options: (b.options as unknown[]).map(String),
      })
    );
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---- vote in a poll (verified; must hold a seat) ----
  app.post("/api/polls/:id/vote", recordDecision("vote"), accountRoute, requireAccount(), async (req, res) => {
    const option = Number((req.body as { option?: unknown })?.option);
    if (!Number.isInteger(option)) return res.status(400).json({ ok: false, reason: "bad_option" });
    const r = await safe(() =>
      service.voteInPoll(Number(req.params.id), service.actingFromAccount(accountOf(req)), option, { requireSeat: false })
    );
    res.status(r.ok ? 200 : 400).json(r);
  });
  app.post("/api/polls/:id/vote", gate(), async (req, res) => {
    const option = Number((req.body as { option?: unknown })?.option);
    if (!Number.isInteger(option)) return res.status(400).json({ ok: false, reason: "bad_option" });
    const r = await service.voteInPoll(Number(req.params.id), acting(req), option);
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---- OneSeat Accounts --------------------------------------------------------------------------
  const registration = opts.registration ?? createRegistrationManager();
  const sweepChain = opts.sweepChain ?? liveSweepChain();

  // Start an in-browser Self registration: returns the QR (scanUrl) and deep link to show.
  app.post("/api/account/register/start", async (req, res) => {
    if (!accountsEnabled()) return res.status(503).json({ ok: false, reason: "accounts_disabled" });
    try {
      // Behind a reverse proxy every request shares req.ip; prefer the forwarded client address.
      const client = req.header("x-forwarded-for")?.split(",")[0]?.trim() || req.ip || "anon";
      const s = await registration.start(client);
      res.json({ sessionId: s.sessionId, scanUrl: s.scanUrl, deepLink: s.deepLink });
    } catch (e) {
      const m = (e as Error)?.message;
      if (m === "rate_limited" || m === "busy") return res.status(429).json({ ok: false, reason: m });
      console.error("[register] start failed:", m);
      res.status(502).json({ ok: false, reason: "self_unavailable" });
    }
  });

  // Poll a registration: pending -> ready (with the account key, shown once to the person).
  app.get("/api/account/register/status", (req, res) => {
    const id = String(req.query.sessionId ?? "");
    const s = id ? registration.status(id) : undefined;
    if (!s) return res.status(404).json({ status: "unknown" });
    res.header("Cache-Control", "no-store");
    res.json(s);
  });

  app.post("/api/account/login", requireAccount(), (req, res) => {
    res.header("Cache-Control", "no-store");
    res.json({ ok: true, account: publicProfile(accountOf(req)) });
  });

  // One-tap Telegram linking: a short-lived, single-use code inside a t.me deep link. The account key
  // itself never goes into a Telegram link.
  app.post("/api/account/telegram-link", requireAccount(), (req, res) => {
    const { code, expiresAt } = createTelegramLinkCode(accountOf(req).nullifier);
    res.header("Cache-Control", "no-store");
    res.json({ ok: true, url: `https://t.me/${config.telegramBotUsername}?start=link_${code}`, expiresAt });
  });

  app.post("/api/account/payout", requireAccount(), (req, res) => {
    const raw = (req.body as { payoutAddress?: unknown })?.payoutAddress;
    if (raw !== null && typeof raw !== "string") return res.status(400).json({ ok: false, reason: "bad_payout_address" });
    try {
      const a = setPayout(accountOf(req).nullifier, raw === null || raw === "" ? null : raw);
      res.json({ ok: true, account: publicProfile(a) });
    } catch (e) {
      res.status(400).json({ ok: false, reason: (e as Error).message });
    }
  });

  // Manually sweep held winnings (and any USDC on the agent wallet) to the payout address.
  app.post("/api/account/sweep", requireAccount(), async (req, res) => {
    const a = accountOf(req);
    if (!a.payoutAddress) return res.status(400).json({ ok: false, reason: "no_payout_address" });
    try {
      const o = await sweepAccount(a.nullifier, sweepChain, [config.usdc.address]);
      res.status(o.status === "error" ? 500 : 200).json({ ok: o.status !== "error", ...o, nullifier: undefined });
    } catch (e) {
      res.status(500).json({ ok: false, reason: (e as Error).message });
    }
  });

  return app;
}

/** Route guard: only requests that carry an account key take the account route. */
function accountRoute(req: Request, _res: Response, next: NextFunction) {
  if (hasAccountKey(req)) return next();
  next("route");
}

/** Chain reads can throw (unknown id, RPC hiccup); turn that into a clean 400 body. */
async function safe(fn: () => Promise<service.Result>): Promise<service.Result> {
  try {
    return await fn();
  } catch (e) {
    return { ok: false, reason: (e as { shortMessage?: string })?.shortMessage ? "chain_error" : "not_found" };
  }
}
