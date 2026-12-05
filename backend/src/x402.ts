import type { Request, Response, NextFunction } from "express";
import { HTTPFacilitatorClient, x402ResourceServer, type RoutesConfig } from "@x402/core/server";
import type { Network } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware } from "@x402/express";
import { config, x402Live } from "./config.js";

// TEMP DIAGNOSTIC - remove before final submission.
// Logs the verbatim facilitator HTTP exchange (verify / settle / supported) at the fetch level, below
// all SDK indirection. This is the decisive signal: if [FAC >> .../settle] never appears, settlement is
// never attempted, and the empty 402 comes from a pre-settle branch in the x402 resource server.
let facLoggerInstalled = false;
function installFacilitatorFetchLogger(): void {
  if (facLoggerInstalled) return;
  facLoggerInstalled = true;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const base: any = globalThis.fetch;
  const host = (() => {
    try {
      return new URL(config.x402Facilitator).host;
    } catch {
      return "api.x402.celo.org";
    }
  })();
  (globalThis as any).fetch = async (input: any, init: any) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    const isFac = typeof url === "string" && url.includes(host);
    if (isFac && init?.body) console.log("[FAC >>]", url, String(init.body).slice(0, 2000));
    const res = await base(input, init);
    if (isFac) {
      const text = await res.clone().text().catch(() => "");
      console.log("[FAC <<]", url, res.status, text.slice(0, 2000));
    }
    return res;
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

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

  installFacilitatorFetchLogger();

  const facilitator = new HTTPFacilitatorClient({
    url: config.x402Facilitator,
    // Attach the metering key to every facilitator request (verify/settle/supported).
    createAuthHeaders: async () => {
      const h = { "X-API-Key": config.x402ApiKey! };
      return { verify: h, settle: h, supported: h };
    },
  });

  // Diagnostic: the x402 middleware turns a failed verify/settle into an empty 402 with no reason.
  // Wrap the facilitator so the real outcome (isValid/invalidReason, success/errorReason, tx) is logged.
  const fac = facilitator as unknown as {
    verify: (p: unknown, r: unknown) => Promise<Record<string, unknown>>;
    settle: (p: unknown, r: unknown) => Promise<Record<string, unknown>>;
  };
  const origVerify = fac.verify.bind(facilitator);
  const origSettle = fac.settle.bind(facilitator);
  fac.verify = async (p, r) => {
    try {
      const res = await origVerify(p, r);
      console.log("[x402.verify]", JSON.stringify({ isValid: res?.isValid, invalidReason: res?.invalidReason, payer: res?.payer }));
      console.log("[x402.verify.full]", JSON.stringify(res));
      return res;
    } catch (e) {
      const err = e as { status?: number; data?: unknown; message?: string };
      console.error("[x402.verify] threw", err?.status ?? "", JSON.stringify(err?.data ?? err?.message ?? String(e)));
      throw e;
    }
  };
  fac.settle = async (p, r) => {
    try {
      const res = await origSettle(p, r);
      console.log("[x402.settle]", JSON.stringify({ success: res?.success, errorReason: res?.errorReason, transaction: res?.transaction, network: res?.network }));
      return res;
    } catch (e) {
      const err = e as { status?: number; data?: unknown; message?: string };
      console.error("[x402.settle] threw", err?.status ?? "", JSON.stringify(err?.data ?? err?.message ?? String(e)));
      throw e;
    }
  };

  const server = new x402ResourceServer(facilitator).register(config.caip2 as Network, new ExactEvmScheme());

  // TEMP DIAGNOSTIC - remove before final submission.
  // Wrap the resource server (not just the facilitator client). verifyPayment's result carries skipHandler
  // and the afterVerify outcome; settlePayment firing (or not) tells us whether the empty 402 is a
  // pre-settle short-circuit. The facilitator-client settle wrapper above only fires if settle is reached.
  const srv = server as unknown as {
    verifyPayment: (...a: unknown[]) => Promise<Record<string, unknown>>;
    settlePayment: (...a: unknown[]) => Promise<Record<string, unknown>>;
  };
  const origVerifyPayment = srv.verifyPayment.bind(server);
  const origSettlePayment = srv.settlePayment.bind(server);
  srv.verifyPayment = async (...a) => {
    const res = await origVerifyPayment(...a);
    console.log("[x402.srv.verifyPayment]", JSON.stringify(res));
    return res;
  };
  srv.settlePayment = async (...a) => {
    console.log("[x402.srv.settlePayment] reached");
    try {
      const res = await origSettlePayment(...a);
      console.log("[x402.srv.settlePayment]", JSON.stringify({ success: res?.success, errorReason: res?.errorReason, transaction: res?.transaction }));
      return res;
    } catch (e) {
      console.error("[x402.srv.settlePayment] threw", JSON.stringify((e as { message?: string })?.message ?? String(e)));
      throw e;
    }
  };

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

/** The settlement tx hash, if the x402 middleware recorded one on the response. */
export function settlementTx(res: Response): string | undefined {
  const h = res.getHeader("x-payment-response") || res.getHeader("payment-response");
  if (typeof h === "string" && h.startsWith("0x")) return h;
  return undefined;
}
