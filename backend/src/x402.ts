import type { Request, Response, NextFunction } from "express";
import { HTTPFacilitatorClient, x402ResourceServer, type RoutesConfig } from "@x402/core/server";
import type { Network } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware } from "@x402/express";
import { config, x402Live } from "./config.js";

type ExpressMiddleware = (req: Request, res: Response, next: NextFunction) => unknown;
const passthrough: ExpressMiddleware = (_req, _res, next) => next();

/**
 * Build an x402 facilitator client + resource server for OneSeat, with concise settle logging.
 *
 * The x402 Express middleware turns a failed verify/settle into an empty 402 with no reason, so we wrap
 * the facilitator to log the real outcome: on a healthy payment it prints the settlement tx; on a failure
 * it names the facilitator's reason (that is how the self-payment misconfiguration was found - a
 * payer == payTo transfer is refused with "self_payment_rejected").
 */
function makeResourceServer(): x402ResourceServer {
  const facilitator = new HTTPFacilitatorClient({
    url: config.x402Facilitator,
    // Attach the metering key to every facilitator request (verify/settle/supported).
    createAuthHeaders: async () => {
      const h = { "X-API-Key": config.x402ApiKey! };
      return { verify: h, settle: h, supported: h };
    },
  });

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

  return new x402ResourceServer(facilitator).register(config.caip2 as Network, new ExactEvmScheme());
}

/** Build the x402 paywall middleware for one route pattern at a fixed price (in base units). */
function buildPaywall(routePattern: string, description: string, price: string): ExpressMiddleware {
  if (!x402Live) return passthrough;
  const routes: RoutesConfig = {
    [routePattern]: {
      description,
      accepts: [
        {
          scheme: "exact",
          network: config.caip2 as Network,
          payTo: config.x402PayTo!,
          price: {
            amount: price, // base units; e.g. "100000" = 0.10 USDC (6 decimals)
            asset: config.usdc.address,
            extra: { name: config.usdc.name, version: config.usdc.version },
          },
        },
      ],
    },
  };
  return paymentMiddleware(routes, makeResourceServer());
}

/**
 * The x402 "join" paywall. Mounted on POST /api/join AFTER the Self gate:
 *   - no Self Agent ID        -> 401 (rejected at the door - the demo rejection)
 *   - verified but unpaid     -> 402 Payment Required (pay a tiny USDC fee to activate your seat)
 *   - verified AND paid        -> handler records the seat (one per human nullifier)
 *
 * When X402_API_KEY / X402_PAY_TO are not set (local dev, tests), this is a passthrough: the Self gate
 * still applies and the join handler records the seat with a simulated payment.
 */
export function joinPaymentMiddleware(): ExpressMiddleware {
  return buildPaywall("POST /api/join", "Activate your OneSeat seat", config.joinPrice);
}

/**
 * The x402 "entry" paywall. Mounted on the Self-signed POST /api/giveaways/:id/enter route, so a verified
 * agent pays a small x402 fee to enter a giveaway - the metered core action. Because the exact flow
 * settles AFTER the handler and the middleware cancels settlement when the handler returns >= 400, the fee
 * is charged only on a successful entry; a failed entry (already entered, closed, no seat) is never
 * charged. The account-key web path stays free.
 */
export function entryPaymentMiddleware(): ExpressMiddleware {
  return buildPaywall("POST /api/giveaways/:id/enter", "Enter a OneSeat giveaway", config.entryPrice);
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
