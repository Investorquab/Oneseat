import { SelfAgentVerifier } from "@selfxyz/agent-sdk";
import express, { type Request, type Response } from "express";
import { config } from "./config.js";

/**
 * The Self Agent ID verifier used to gate OneSeat.
 *
 * IMPORTANT sybil nuance: the verifier's `sybilLimit(n)` rejects a human who has MORE than `n` agents.
 * OneSeat's whole point is that many agents behind one person collapse to ONE seat, so we must NOT reject
 * people for owning several agents - "one seat per person" is enforced by us, keyed on the human nullifier
 * (in the DB and re-checked on-chain). We set the limit to 10, which is exactly the on-chain registry's
 * cap of agents per human on mainnet: the check is enabled (so the nullifier is returned) and it matches
 * the real ceiling, so no legitimate human is ever turned away for running up to their allowed agents.
 */
// The Self SDK verifier takes a SINGLE RPC url, so pass only the first of a comma-separated
// CELO_RPC_URL list (viem elsewhere uses the whole list with fallback).
const verifierRpc = config.rpcUrl.split(",")[0].trim();

export const verifier = SelfAgentVerifier.create()
  .network(config.isMainnet ? "mainnet" : "testnet")
  .registry(config.selfRegistry)
  .rpc(verifierRpc)
  .sybilLimit(10)
  // The x402 join flow re-sends the same signed request once (first call -> 402, retried with payment),
  // which the in-memory replay cache would reject as a replay. One seat/entry/vote per human is already
  // enforced by the nullifier (on-chain and in the DB), so this check is redundant here; turn it off.
  .replayProtection(false)
  .build();

/**
 * Express JSON parser that preserves the exact raw body bytes. The Self signature covers the raw body,
 * so `verifier.auth()` needs them unchanged - never a re-serialised parsed body.
 */
export function rawBodyJson() {
  return express.json({
    verify: (req: Request & { rawBody?: Buffer }, _res: Response, buf: Buffer) => {
      req.rawBody = buf;
    },
  });
}

/** Middleware that verifies the Self Agent ID signature and sets `req.agent`. 401 if not human-backed. */
export function requireHuman() {
  return verifier.auth();
}

/**
 * The human nullifier as a decimal string, from a verified request. OneSeat keys seats on this.
 */
export function nullifierOf(req: Request): string {
  const agent = (req as any).agent;
  if (!agent) throw new Error("requireHuman() must run before nullifierOf()");
  return agent.nullifier.toString();
}

export function agentOf(req: Request): { address: string; agentId: string; nullifier: string } {
  const agent = (req as any).agent;
  return {
    address: agent.address,
    agentId: agent.agentId.toString(),
    nullifier: agent.nullifier.toString(),
  };
}
