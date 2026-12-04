import "dotenv/config";
import { celo, celoSepolia } from "viem/chains";

/** "mainnet" or "testnet" (Celo Sepolia). Defaults to testnet for safe local dev. */
export type NetworkName = "mainnet" | "testnet";

const NETWORK = (process.env.NETWORK as NetworkName) || "testnet";
const isMainnet = NETWORK === "mainnet";

interface NetworkConfig {
  chain: typeof celo | typeof celoSepolia;
  chainId: number;
  rpcUrl: string;
  /** CAIP-2 id used by x402 (e.g. "eip155:42220"). */
  caip2: string;
  /** Self Agent ID registry on this network. */
  selfRegistry: `0x${string}`;
  /** x402 facilitator base URL. */
  x402Facilitator: string;
  /** USDC token used for x402 join payments (the facilitator's default asset). */
  usdc: { address: `0x${string}`; name: string; version: string; decimals: number };
}

const NETWORKS: Record<NetworkName, NetworkConfig> = {
  mainnet: {
    chain: celo,
    chainId: 42220,
    rpcUrl: process.env.CELO_RPC_URL || "https://forno.celo.org",
    caip2: "eip155:42220",
    selfRegistry: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
    x402Facilitator: "https://api.x402.celo.org",
    usdc: { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", name: "USDC", version: "2", decimals: 6 },
  },
  testnet: {
    chain: celoSepolia,
    chainId: 11142220,
    rpcUrl: process.env.CELO_RPC_URL || "https://forno.celo-sepolia.celo-testnet.org",
    caip2: "eip155:11142220",
    selfRegistry: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
    x402Facilitator: "https://api.x402.sepolia.celo.org",
    usdc: { address: "0x01C5C0122039549AD1493B8220cABEdD739BC44E", name: "USDC", version: "2", decimals: 6 },
  },
};

const net = NETWORKS[NETWORK];

function opt(name: string): string | undefined {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

export const config = {
  network: NETWORK,
  isMainnet,
  ...net,

  // Deployed OneSeat contracts (from contracts/deployments/<network>.json).
  giveawayAddress: opt("GIVEAWAY_ADDRESS") as `0x${string}` | undefined,
  pollAddress: opt("POLL_ADDRESS") as `0x${string}` | undefined,
  selfRegistry: (opt("SELF_AGENT_REGISTRY") as `0x${string}`) || net.selfRegistry,

  // Backend operator wallet (submits off-chain-tap entrants/votes and resolves draws).
  operatorPrivateKey: opt("OPERATOR_PRIVATE_KEY") as `0x${string}` | undefined,
  // Optional: pay gas in a stablecoin via Celo fee abstraction (adapter address).
  feeCurrency: opt("FEE_CURRENCY") as `0x${string}` | undefined,

  // ERC-8021 attribution. Code issued on loops.house enrollment (celo_...). The repo slug
  // lets us assert the code matches at startup.
  attributionCode: opt("ATTRIBUTION_CODE"),
  githubRepo: opt("GITHUB_REPO"), // "owner/repo"

  // x402 join / activation.
  x402ApiKey: opt("X402_API_KEY"), // seller key from x402.celo.org; unset => dev mode
  x402PayTo: (opt("X402_PAY_TO") as `0x${string}`) || undefined, // seller wallet that receives joins
  joinPrice: opt("JOIN_PRICE") || "100000", // base units; 100000 = 0.10 USDC (6 decimals)

  // Telegram bot (optional; unset => bot disabled).
  telegramBotToken: opt("TELEGRAM_BOT_TOKEN"),
  // Telegram user ids allowed to create operator-funded giveaways/polls from the bot.
  adminTelegramIds: (opt("ADMIN_TELEGRAM_IDS") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  // OneSeat Accounts. 32-byte AES-256-GCM key (64 hex chars or base64) that encrypts each account's
  // Self agent key at rest. Unset => account endpoints answer 503 (the rest of the backend still runs).
  accountEncKey: opt("ACCOUNT_ENC_KEY"),
  // Web app URL used in Telegram links to the verify page. Defaults to PUBLIC_URL.
  webUrl: opt("WEB_URL") || opt("PUBLIC_URL") || "http://localhost:5173",
  // Average block time, used to turn a Telegram "duration=60m" into a draw block. Celo is ~1s.
  blockTimeSeconds: Number(opt("BLOCK_TIME_SECONDS") || 1),

  // OneSeat Accounts. 32-byte key (64 hex chars, or base64/base64url) that encrypts each account's
  // Self agent private key at rest with AES-256-GCM. Unset => account features are disabled.
  accountEncKey: opt("ACCOUNT_ENC_KEY"),
  // Public URL of the web app (the bot links people here to verify). Defaults to PUBLIC_URL.
  webUrl: opt("WEB_URL") || opt("PUBLIC_URL") || "http://localhost:5173",
  // Seconds per block, used to turn bot durations (60m, 1h) into block counts. Celo L2 is ~1s.
  blockTimeSeconds: Number(opt("BLOCK_TIME_SECONDS") || 1),
  // Winnings sweep: the most native CELO (wei) the operator will top up per sweep for gas, and the
  // smallest token balance (base units) worth sweeping (stops dust from draining operator gas).
  sweepMaxGasTopUpWei: BigInt(opt("SWEEP_MAX_GAS_TOPUP_WEI") || "50000000000000000"), // 0.05 CELO
  sweepMinAmount: BigInt(opt("SWEEP_MIN_AMOUNT") || "1000"), // 0.001 USDC

  // Server.
  port: Number(opt("PORT") || 8080),
  databasePath: opt("DATABASE_PATH") || "./oneseat.sqlite",
  publicUrl: opt("PUBLIC_URL") || "http://localhost:8080",
} as const;

/** True when real x402 settlement is configured; otherwise the backend runs a dev join flow. */
export const x402Live = Boolean(config.x402ApiKey && config.x402PayTo);

export type Config = typeof config;
