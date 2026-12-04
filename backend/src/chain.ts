import { createPublicClient, createWalletClient, http, fallback, pad, getAddress, encodeFunctionData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { withAttribution, toDataSuffix } from "@celo/attribution-tags";
import { config } from "./config.js";
import { resolveAttributionCode, warnUntagged } from "./attribution.js";
import { giveawayAbi, pollAbi, selfRegistryAbi, erc20Abi } from "./abi.js";

/**
 * Transport with automatic retries, so a flaky public RPC (e.g. a busy forno node) does not surface as a
 * one-off failure. Set CELO_RPC_URL to a comma-separated list to fall back across several endpoints
 * (e.g. a dedicated Chainstack URL first, then the public node).
 */
function rpcTransport() {
  const urls = config.rpcUrl.split(",").map((s) => s.trim()).filter(Boolean);
  const opts = { retryCount: 4, retryDelay: 400, timeout: 20_000 } as const;
  const transports = urls.map((u) => http(u, opts));
  return transports.length > 1 ? fallback(transports) : transports[0];
}

/** Public client for reads. */
export const publicClient = createPublicClient({
  chain: config.chain,
  transport: rpcTransport(),
});

/** The agent key the Self registry uses: the address left-padded to bytes32. */
export function agentKey(address: string): `0x${string}` {
  return pad(getAddress(address), { size: 32 });
}

export interface HumanResult {
  nullifier: bigint;
  ok: boolean;
}

/** Resolve an address to the unique human behind it (verified agent + fresh proof). */
export async function humanOf(address: string): Promise<HumanResult> {
  const key = agentKey(address);
  const verified = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "isVerifiedAgent",
    args: [key],
  });
  if (!verified) return { nullifier: 0n, ok: false };
  const agentId = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getAgentId",
    args: [key],
  });
  if (agentId === 0n) return { nullifier: 0n, ok: false };
  const fresh = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "isProofFresh",
    args: [agentId],
  });
  if (!fresh) return { nullifier: 0n, ok: false };
  const nullifier = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getHumanNullifier",
    args: [agentId],
  });
  return { nullifier, ok: true };
}

/**
 * The registry's agent id and human nullifier for an agent address, without the freshness gate.
 * Used right after a Self registration completes: getHumanNullifier(getAgentId(pad(address))).
 */
export async function agentHuman(address: string): Promise<{ agentId: bigint; nullifier: bigint }> {
  const agentId = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getAgentId",
    args: [agentKey(address)],
  });
  if (agentId === 0n) return { agentId, nullifier: 0n };
  const nullifier = await publicClient.readContract({
    address: config.selfRegistry,
    abi: selfRegistryAbi,
    functionName: "getHumanNullifier",
    args: [agentId],
  });
  return { agentId, nullifier };
}

// ---- Operator wallet (optional; required only for writes) --------------------------------------

let _operator: ReturnType<typeof buildOperator> | undefined;

function buildOperator() {
  if (!config.operatorPrivateKey) {
    throw new Error("OPERATOR_PRIVATE_KEY is not set; this action needs the backend operator wallet");
  }
  const account = privateKeyToAccount(config.operatorPrivateKey);
  const base = createWalletClient({ account, chain: config.chain, transport: rpcTransport() });
  const code = resolveAttributionCode();
  if (!code) {
    warnUntagged();
    return base;
  }
  // Tag every transaction this client sends with the ERC-8021 attribution suffix.
  return base.extend(withAttribution(code));
}

/** The operator wallet client, tagged with the ERC-8021 attribution suffix on every tx. */
export function operator() {
  if (!_operator) _operator = buildOperator();
  return _operator;
}

export function operatorAddress(): `0x${string}` {
  return operator().account.address;
}

/** Common write options (fee abstraction when configured). Typed loosely to bridge viem/Celo fields. */
function writeOpts(params: Record<string, unknown>) {
  const extra = config.feeCurrency ? { feeCurrency: config.feeCurrency } : {};
  return { ...params, chain: config.chain, account: operator().account, ...extra } as never;
}

export async function currentBlock(): Promise<bigint> {
  return publicClient.getBlockNumber();
}

// ---- Giveaway reads ----------------------------------------------------------------------------

export async function getGiveaway(id: bigint) {
  const [host, token, prize, winnerCount, rule, entryMode, drawBlock, state, entrantCount] =
    await publicClient.readContract({
      address: config.giveawayAddress!,
      abi: giveawayAbi,
      functionName: "getGiveaway",
      args: [id],
    });
  return { id, host, token, prize, winnerCount, rule, entryMode, drawBlock, state, entrantCount };
}

export async function getEntrants(id: bigint): Promise<readonly `0x${string}`[]> {
  return publicClient.readContract({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "getEntrants",
    args: [id],
  });
}

export async function giveawayNextId(): Promise<bigint> {
  return publicClient.readContract({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "nextId",
  });
}

// ---- Giveaway writes (operator) ----------------------------------------------------------------

export async function commitEntrants(id: bigint, entrants: `0x${string}`[]): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "commitEntrants",
    args: [id, entrants],
  }));
}

export async function resolveGiveaway(id: bigint): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "resolve",
    args: [id],
  }));
}

// ---- Poll reads/writes -------------------------------------------------------------------------

export async function getPoll(id: bigint) {
  const [host, numOptions, closeBlock, mode, votes, closed] = await publicClient.readContract({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "getPoll",
    args: [id],
  });
  return { id, host, numOptions, closeBlock, mode, votes, closed };
}

export async function pollNextId(): Promise<bigint> {
  return publicClient.readContract({ address: config.pollAddress!, abi: pollAbi, functionName: "nextId" });
}

export async function getTally(id: bigint): Promise<readonly bigint[]> {
  return publicClient.readContract({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "getTally",
    args: [id],
  });
}

export async function commitVotes(id: bigint, voters: `0x${string}`[], options: number[]): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "commitVotes",
    args: [id, voters, options],
  }));
}

// ---- Operator-funded creation (used by the Telegram/host flows) --------------------------------

/** Approve the giveaway contract to pull `amount` of `token` from the operator, if needed. */
export async function approveGiveawaySpend(token: `0x${string}`, amount: bigint): Promise<void> {
  const owner = operatorAddress();
  const allowance = await publicClient.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, config.giveawayAddress!],
  });
  if (allowance >= amount) return;
  const hash = await operator().writeContract(writeOpts({
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [config.giveawayAddress!, amount],
  }));
  await waitForTx(hash);
}

export async function createGiveawayAsOperator(args: {
  token: `0x${string}`;
  prize: bigint;
  winnerCount: number;
  rule: number;
  entryMode: number;
  drawBlock: bigint;
}): Promise<`0x${string}`> {
  await approveGiveawaySpend(args.token, args.prize);
  return operator().writeContract(writeOpts({
    address: config.giveawayAddress!,
    abi: giveawayAbi,
    functionName: "createGiveaway",
    args: [args.token, args.prize, args.winnerCount, args.rule, args.entryMode, args.drawBlock],
  }));
}

export async function createPollAsOperator(numOptions: number, closeBlock: bigint, mode: number): Promise<`0x${string}`> {
  return operator().writeContract(writeOpts({
    address: config.pollAddress!,
    abi: pollAbi,
    functionName: "createPoll",
    args: [numOptions, closeBlock, mode],
  }));
}

export async function waitForTx(hash: `0x${string}`) {
  return publicClient.waitForTransactionReceipt({ hash });
}

// ---- Tokens ------------------------------------------------------------------------------------

const _decimals = new Map<string, number>();
/** ERC-20 decimals (cached). USDC is known up front. */
export async function tokenDecimals(token: string): Promise<number> {
  const k = token.toLowerCase();
  if (k === config.usdc.address.toLowerCase()) return config.usdc.decimals;
  const hit = _decimals.get(k);
  if (hit !== undefined) return hit;
  const d = await publicClient.readContract({ address: token as `0x${string}`, abi: erc20Abi, functionName: "decimals" });
  _decimals.set(k, Number(d));
  return Number(d);
}

export async function tokenBalance(token: `0x${string}`, owner: `0x${string}`): Promise<bigint> {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}

// ---- Account agent wallets (prize sweep only) --------------------------------------------------

/** A wallet client for an account's agent key, tagged with the ERC-8021 attribution suffix. */
function agentWallet(privateKey: `0x${string}`) {
  const account = privateKeyToAccount(privateKey);
  const base = createWalletClient({ account, chain: config.chain, transport: rpcTransport() });
  const code = resolveAttributionCode();
  if (!code) {
    warnUntagged();
    return base;
  }
  return base.extend(withAttribution(code));
}

function sweepFeeOpts(): Record<string, unknown> {
  return config.sweepGasMode === "fee-currency" && config.sweepFeeCurrency ? { feeCurrency: config.sweepFeeCurrency } : {};
}

/** Gas units for the agent's prize transfer (padded for the attribution suffix). */
async function sweepGas(agent: `0x${string}`, token: `0x${string}`, to: `0x${string}`, amount: bigint): Promise<bigint> {
  const gas = await publicClient.estimateContractGas({
    account: agent,
    address: token,
    abi: erc20Abi,
    functionName: "transfer",
    args: [to, amount],
    ...sweepFeeOpts(),
  } as never);
  return gas + 10_000n;
}

/** The live SweepChain used by the watcher and POST /api/account/sweep. */
export function liveSweepChain() {
  return {
    tokenBalance,
    async prepareGas(agent: `0x${string}`, token: `0x${string}`, to: `0x${string}`, amount: bigint): Promise<bigint> {
      const gas = await sweepGas(agent, token, to, amount);
      if (config.sweepGasMode === "fee-currency" && config.sweepFeeCurrency) {
        // Gas price quoted in the fee currency (18-decimal adapter units); hold back 2x as the fee reserve.
        const priceHex = (await publicClient.request({
          method: "eth_gasPrice",
          params: [config.sweepFeeCurrency],
        } as never)) as `0x${string}`;
        const fee18 = gas * BigInt(priceHex) * 2n;
        const dec = await tokenDecimals(token);
        return dec < 18 ? fee18 / 10n ** BigInt(18 - dec) + 1n : fee18;
      }
      // CELO mode: the operator drips just enough CELO for this one transfer.
      const fees = await publicClient.estimateFeesPerGas();
      const need = gas * (fees.maxFeePerGas ?? (await publicClient.getGasPrice())) * 2n;
      const have = await publicClient.getBalance({ address: agent });
      if (have < need) {
        const op = operator() as any;
        const hash: `0x${string}` = await op.sendTransaction(writeOpts({ to: agent, value: need - have }));
        await waitForTx(hash);
      }
      return 0n;
    },
    async transferToken(privateKey: `0x${string}`, token: `0x${string}`, to: `0x${string}`, amount: bigint) {
      const w = agentWallet(privateKey);
      return w.writeContract({
        address: token,
        abi: erc20Abi,
        functionName: "transfer",
        args: [to, amount],
        chain: config.chain,
        account: w.account,
        ...sweepFeeOpts(),
      } as never) as Promise<`0x${string}`>;
    },
    waitForTx,
  };
}

// ---- Events (watcher) --------------------------------------------------------------------------

export async function giveawayEvents(fromBlock: bigint, toBlock: bigint) {
  const [created, resolved] = await Promise.all([
    publicClient.getContractEvents({ address: config.giveawayAddress!, abi: giveawayAbi, eventName: "GiveawayCreated", fromBlock, toBlock }),
    publicClient.getContractEvents({ address: config.giveawayAddress!, abi: giveawayAbi, eventName: "Resolved", fromBlock, toBlock }),
  ]);
  return { created, resolved };
}

// ---- Host-funded creation (Telegram): calldata the host sends from their own wallet ------------

/** ERC-8021 suffix appended to host calldata so host-sent txs are attributed too (empty if no code). */
export function attributionSuffix(): `0x${string}` | "" {
  const code = resolveAttributionCode();
  return code ? toDataSuffix(code) : "";
}

export function hostFundingTxs(args: {
  token: `0x${string}`;
  prize: bigint;
  winnerCount: number;
  rule: number;
  entryMode: number;
  drawBlock: bigint;
}): { to: `0x${string}`; value: string; data: `0x${string}` }[] {
  const suffix = attributionSuffix().replace(/^0x/, "");
  const approve = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [config.giveawayAddress!, args.prize] });
  const create = encodeFunctionData({
    abi: giveawayAbi,
    functionName: "createGiveaway",
    args: [args.token, args.prize, args.winnerCount, args.rule, args.entryMode, args.drawBlock],
  });
  return [
    { to: args.token, value: "0", data: `${approve}${suffix}` as `0x${string}` },
    { to: config.giveawayAddress!, value: "0", data: `${create}${suffix}` as `0x${string}` },
  ];
}
