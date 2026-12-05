import { SelfAgentVerifier } from "@selfxyz/agent-sdk";
import express, { type Request, type Response } from "express";
import { config } from "./config.js";

/**
 * The Self Agent ID verifier used to gate OneSeat.
 *
 * IMPORTANT sybil nuance: the verifier's `sybilLimit(n)` rejects a human who has MORE than `n` agents,
 * and the on-chain registry already allows up to 10 agents per human on mainnet. We do NOT want to turn
 * people away for owning several agents - OneSeat enforces "one seat per person" itself, keyed on the
 * human nullifier. But the nullifier is only populated when the sybil check is *enabled* (not 0). So we
 * set a high limit: the check is on (nullifier is returned) yet it never actually rejects anyone.
 */
// The Self SDK verifier takes a SINGLE RPC url, so pass only the first of a comma-separated
// CELO_RPC_URL list (viem elsewhere uses the whole list with fallback).
const verifierRpc = config.rpcUrl.split(",")[0].trim();

export const verifier = SelfAgentVerifier.create()
  .network(config.isMainnet ? "mainnet" : "testnet")
  .registry(config.selfRegistry)
  .rpc(verifierRpc)
  .sybilLimit(1000)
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
