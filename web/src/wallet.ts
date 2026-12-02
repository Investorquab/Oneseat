import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type Chain,
} from "viem";
import { celo, celoSepolia } from "viem/chains";

export function chainFor(chainId: number): Chain {
  return chainId === 42220 ? celo : celoSepolia;
}

export function publicClientFor(chainId: number) {
  return createPublicClient({ chain: chainFor(chainId), transport: http() });
}

/** Connect an injected EOA wallet (MetaMask etc.) for host actions. */
export async function connectWallet(chainId: number): Promise<{ address: Address; walletClient: ReturnType<typeof createWalletClient> }> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No injected wallet found. Install MetaMask or a Celo wallet.");
  const [address] = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  const hex = `0x${chainId.toString(16)}`;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch {
    // Chain may not be added; ignore and let the tx surface the error.
  }
  const walletClient = createWalletClient({ account: address, chain: chainFor(chainId), transport: custom(eth) });
  return { address, walletClient };
}

export function short(addr?: string): string {
  return addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "";
}
