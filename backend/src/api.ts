import express, { type Request, type Response, type NextFunction } from "express";
import { config } from "./config.js";
import { rawBodyJson, requireHuman, agentOf } from "./self.js";
import { joinPaymentMiddleware, settlementTx } from "./x402.js";
import * as service from "./service.js";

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

export function createApp() {
  const app = express();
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
      usdc: config.usdc,
      publicUrl: config.publicUrl,
    });
  });

  app.get("/api/stats", (_req, res) => res.json(service.stats()));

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
  app.post("/api/join", requireHuman(), joinPaymentMiddleware(), (req: Request, res: Response) => {
    const agent = acting(req);
    const { seat, alreadyHadSeat } = service.activateSeat(agent, settlementTx(res));
    res.json({ ok: true, alreadyHadSeat, seat });
  });

  // ---- check your own seat (verified) ----
  app.post("/api/seat", requireHuman(), (req, res) => {
    const agent = acting(req);
    res.json({ nullifier: agent.nullifier, hasSeat: service.hasSeat(agent.nullifier) });
  });

  // ---- enter a giveaway (verified; must hold a seat) ----
  app.post("/api/giveaways/:id/enter", requireHuman(), async (req, res) => {
    const r = await service.enterGiveaway(Number(req.params.id), acting(req));
    res.status(r.ok ? 200 : 400).json(r);
  });

  // ---- vote in a poll (verified; must hold a seat) ----
  app.post("/api/polls/:id/vote", requireHuman(), async (req, res) => {
    const option = Number((req.body as { option?: unknown })?.option);
    if (!Number.isInteger(option)) return res.status(400).json({ ok: false, reason: "bad_option" });
    const r = await service.voteInPoll(Number(req.params.id), acting(req), option);
    res.status(r.ok ? 200 : 400).json(r);
  });

  return app;
}
