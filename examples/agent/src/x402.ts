import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

/**
 * Install an x402-paying global fetch, so when the OneSeat backend answers a join with 402 Payment
 * Required, the agent signs and settles a stablecoin payment and the request is retried automatically.
 *
 * SelfAgent.fetch() calls globalThis.fetch under the hood, so wrapping it here means one request carries
 * BOTH the Self Agent ID signature (added by SelfAgent) and the x402 payment (added by this wrapper).
 * Harmless on endpoints that are not paywalled: wrapFetchWithPayment only acts on a 402.
 *
 * Returns a restore function.
 */
export function installX402(privateKey: string, network: "mainnet" | "testnet"): () => void {
  const caip2 = network === "mainnet" ? "eip155:42220" : "eip155:11142220";
  const key = (privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`) as `0x${string}`;
  // USDC on Celo settles via a signed EIP-3009 authorization, so a local account (address +
  // signTypedData) is all the buyer scheme needs; the facilitator submits and pays gas.
  const account = privateKeyToAccount(key);
  const client = new x402Client().register(caip2, new ExactEvmScheme(account));
  const original = globalThis.fetch;
  globalThis.fetch = wrapFetchWithPayment(original, client) as typeof globalThis.fetch;
  return () => {
    globalThis.fetch = original;
  };
}
