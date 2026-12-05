import type { Request, Response, NextFunction } from "express";
import { HTTPFacilitatorClient, x402ResourceServer, type RoutesConfig } from "@x402/core/server";
import type { Network } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware } from "@x402/express";
import { config, x402Live } from "./config.js";

/**
 * The x402 "join" paywall for OneSeat.
 *
 * Mounted on POST /api/join AFTER the Self gate, so the flow is:
 *   - no Self Agent ID        -> 401 (rejected at the door - the demo rejection)
 *   - verified but unpaid     -> 402 Payment Required (pay a tiny USDC fee to activate your seat)
 *   - verified AND paid       -> handler records the seat (one per human nullifier)
 *
 * When X402_API_KEY / X402_PAY_TO are not set (local dev, tests), this is a passthrough: the Self gate
 * still applies, and the join handler records the seat with a simulated payment. Flip to live by setting
 * the two env vars (seller key from x402.celo.org and your PayTo address).
 */
export function joinPaymentMiddleware(): (req: Request, res: Response, next: NextFunction) => unknown {
  if (!x402Live) {
    return (_req, _res, next) => next();
  }

  const facilitator = new HTTPFacilitatorClient({
    url: config.x402Facilitator,
    // Attach the metering key to every facilitator request (verify/settle/supported).
    createAuthHeaders: async () => {
      const h = { "X-API-Key": config.x402ApiKey! };
      return { verify: h, settle: h, supported: h };
    },
  });

  // The x402 Express middleware turns a failed verify/settle into an empty 402 with no reason, so we wrap
  // the facilitator to log the real outcome. Keep this concise line: on a healthy join it prints the
  // settlement tx; on a failure it names the facilitator's reason (that is how the self-payment
  // misconfiguration was found - a payer == payTo transfer is refused with "self_payment_rejected").
  const fac = facilitator as unknown as {
    verify: (p: unknown, r: unknown) => Promise<Record<string, unknown>>;
    settle: (p: unknown, r: unknown) => Promise<Record<string, unknown>>;
  };
  const origVerify = fac.verify.bind(facilitator);
  const origSettle = fac.settle.bind(facilitator);
  fac.verify = async (p, r) => {
    const res = await origVerify(p, r);
    if (!res?.isValid) console.warn("[x402.verify]", JSON.stringify({ isValid: res?.isValid, invalidReason: res?.invalidReason, payer: res?.payer }));
    return res;
  };
  fac.settle = async (p, r) => {
    try {
      const res = await origSettle(p, r);
      console.log("[x402.settle]", JSON.stringify({ success: res?.success, errorReason: res?.errorReason, transaction: res?.transaction, network: res?.network }));
      return res;
    } catch (e) {
      const err = e as { status?: number; data?: unknown; message?: string };
      console.error("[x402.settle] failed", err?.status ?? "", JSON.stringify(err?.data ?? err?.message ?? String(e)));
      throw e;
    }
  };

  const server = new x402ResourceServer(facilitator).register(config.caip2 as Network, new ExactEvmScheme());

  const routes: RoutesConfig = {
    "POST /api/join": {
      description: "Activate your OneSeat seat",
      accepts: [
        {
          scheme: "exact",
          network: config.caip2 as Network,
          payTo: config.x402PayTo!,
          price: {
            amount: config.joinPrice, // base units; "100000" = 0.10 USDC
            asset: config.usdc.address,
            extra: { name: config.usdc.name, version: config.usdc.version },
          },
        },
      ],
    },
  };

  return paymentMiddleware(routes, server);
}

/**
 * The settlement tx hash, if the x402 middleware recorded one on the response.
 *
 * x402 v2 sets PAYMENT-RESPONSE to base64(JSON.stringify({ success, transaction, network, ... })), so we
 * decode it and read `transaction`. (v1 sometimes sent a raw 0x hash; we accept that too.)
 */
export function settlementTx(res: Response): string | undefined {
  const h = res.getHeader("payment-response") || res.getHeader("x-payment-response");
  if (typeof h !== "string" || h.length === 0) return undefined;
  if (h.startsWith("0x")) return h;
  try {
    const decoded = JSON.parse(Buffer.from(h, "base64").toString("utf8")) as { transaction?: unknown };
    const tx = decoded?.transaction;
    return typeof tx === "string" && tx.startsWith("0x") && tx.length > 2 ? tx : undefined;
  } catch {
    return undefined;
  }
}
