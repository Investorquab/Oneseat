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

/**
 * The dollar stablecoin the x402 join (and operator-funded prizes) use. Pick with STABLE=USDC|USDT|USAT.
 * All three settle gaslessly over the Celo x402 facilitator via EIP-3009; the EIP-712 name/version differ
 * per token and must be exact. Testnet only has USDC.
 */
const STABLES: Record<NetworkName, Record<string, { address: `0x${string}`; name: string; version: string; decimals: number }>> = {
  mainnet: {
    USDC: { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", name: "USDC", version: "2", decimals: 6 },
    USDT: { address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", name: "Tether USD", version: "1", decimals: 6 },
    USAT: { address: "0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771", name: "Tether America USD", version: "1", decimals: 6 },
  },
  testnet: {
    USDC: { address: "0x01C5C0122039549AD1493B8220cABEdD739BC44E", name: "USDC", version: "2", decimals: 6 },
  },
};
const STABLE = (process.env.STABLE || "USDC").toUpperCase();
const stable = STABLES[NETWORK][STABLE] ?? net.usdc;

/**
 * Celo Mento local-currency stables (18 decimals). A giveaway prize can be funded in any of these too,
 * not only the dollar stables, so hosts can run a drop in their own currency.
 */
const LOCALS: Record<NetworkName, Record<string, { address: `0x${string}`; decimals: number }>> = {
  // Every address, symbol and decimals below was validated on Celo mainnet (standard ERC-20: symbol,
  // decimals and totalSupply all respond). The giveaway contract and the sweep are token-agnostic, so
  // these fund and pay out through the same approve -> createGiveaway -> sweep path as the dollar stables.
  mainnet: {
    cUSD: { address: "0x765DE816845861e75A25fCA122bb6898B8B1282a", decimals: 18 },
    cEUR: { address: "0xD8763CBa276a3738E6DE85b4b3bF5FDed6D6cA73", decimals: 18 },
    cKES: { address: "0x456a3D042C0DbD3db53D5489e98dFb038553B0d0", decimals: 18 },
    cNGN: { address: "0xE2702Bd97ee33c88c8f6f92DA3B733608aa76F71", decimals: 18 },
    cCOP: { address: "0x8A567e2aE79CA692Bd748aB832081C45de4041eA", decimals: 18 },
    cGHS: { address: "0xfAeA5F3404bbA20D3cc2f8C4B0A888F55a3c7313", decimals: 18 },
    cGBP: { address: "0xCCF663b1fF11028f0b19058d0f7B674004a40746", decimals: 18 },
  },
  testnet: {},
};

/** Every token a giveaway prize can use, by symbol: the dollar stables plus the Celo locals. */
const prizeTokens: Record<string, { address: `0x${string}`; decimals: number }> = {};
for (const [sym, info] of Object.entries(STABLES[NETWORK])) prizeTokens[sym] = { address: info.address, decimals: info.decimals };
for (const [sym, info] of Object.entries(LOCALS[NETWORK])) prizeTokens[sym] = info;

function opt(name: string): string | undefined {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

export const config = {
  network: NETWORK,
  isMainnet,
  ...net,
  // The active stablecoin for the x402 join (chosen by STABLE; overrides net.usdc).
  usdc: stable,
  // All stablecoins known on this network, by symbol. Giveaway prizes can be funded in any of them
  // (the giveaway contract takes a per-prize token), independently of the x402 join token.
  stables: STABLES[NETWORK],
  // Every token a giveaway prize can be funded in (dollar stables + Celo local-currency stables).
  tokens: prizeTokens,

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
  // The team's own agent wallets. Any human seen acting through one of these is counted as TEAM on the
  // public proof page, never as independent use (the operator / test agent is always included).
  teamAddresses: Array.from(
    new Set(
      ["0x8270c894048426Bde44D902156aE5C0324AA7F4e", ...(opt("TEAM_ADDRESSES") ?? "").split(",")]
        .map((a) => a.trim().toLowerCase())
        .filter((a) => /^0x[0-9a-f]{40}$/.test(a))
    )
  ),
  joinPrice: opt("JOIN_PRICE") || "100000", // base units; 100000 = 0.10 USDC (6 decimals)
  // Per-entry x402 fee: a verified agent pays this to enter a giveaway (the metered core action).
  // Settled only on a successful entry; a failed entry (already entered, closed) is never charged.
  entryPrice: opt("ENTRY_PRICE") || "20000", // base units; 20000 = 0.02 USDC (6 decimals)

  // Telegram bot (optional; unset => bot disabled).
  telegramBotToken: opt("TELEGRAM_BOT_TOKEN"),
  // The bot's public username (without @), used to build one-tap t.me links from the web app.
  telegramBotUsername: (opt("TELEGRAM_BOT_USERNAME") || "oneseatbot").replace(/^@/, ""),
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
  // How an account's agent wallet pays gas for the prize sweep:
  //  "celo"         - the operator drips just enough CELO to the agent wallet (default)
  //  "fee-currency" - the agent pays in SWEEP_FEE_CURRENCY (a Celo fee adapter, e.g. the USDC adapter)
  //                   and a small fee reserve is held back from the swept amount
  sweepGasMode: (opt("SWEEP_GAS_MODE") === "fee-currency" ? "fee-currency" : "celo") as "celo" | "fee-currency",
  sweepFeeCurrency: (opt("SWEEP_FEE_CURRENCY") || opt("FEE_CURRENCY")) as `0x${string}` | undefined,

  // Event sync (watcher). Historical giveaway/poll events are backfilled from this block in chunks that
  // respect the RPC provider's getLogs range cap (Forno allows 5000). Defaults to the mainnet deploy block.
  giveawayFromBlock: opt("GIVEAWAY_FROM_BLOCK") || (isMainnet ? "84524069" : "0"),
  logChunkBlocks: Number(opt("LOG_CHUNK_BLOCKS") || 2000),

  // Server.
  port: Number(opt("PORT") || 8080),
  databasePath: opt("DATABASE_PATH") || "./oneseat.sqlite",
  publicUrl: opt("PUBLIC_URL") || "http://localhost:8080",
} as const;

/** True when real x402 settlement is configured; otherwise the backend runs a dev join flow. */
export const x402Live = Boolean(config.x402ApiKey && config.x402PayTo);

export type Config = typeof config;
