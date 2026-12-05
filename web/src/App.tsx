import { useEffect, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { api, type ApiConfig } from "./api.js";
import { publicClientFor, connectWallet, short } from "./wallet.js";
import { giveawayAbi, pollAbi, erc20Abi, Rule, EntryMode, PollMode, ruleName, stateName } from "./abi.js";
import { recomputeWinners, sameAddresses } from "./draw.js";
import { AccountView, useAccount, type AccountState } from "./Account.js";

type Tab = "home" | "giveaways" | "polls" | "verify" | "host" | "account";
const TABS: Tab[] = ["home", "giveaways", "polls", "verify", "host", "account"];

const tabFromHash = (): Tab => {
  const h = window.location.hash.replace(/^#/, "") as Tab;
  return TABS.includes(h) ? h : "home";
};

/** Friendly text for the API's participation reasons. */
const REASON: Record<string, string> = {
  already_entered: "You're already entered. One seat per person.",
  already_voted: "You've already voted. One vote per person.",
  not_open: "This giveaway isn't open.",
  closed_for_entries: "Entries are closed.",
  closed: "Voting has closed.",
  not_tap_mode: "This one takes on-chain participation only.",
  bad_option: "Invalid option.",
};

export function App() {
  const [config, setConfig] = useState<ApiConfig | null>(null);
  const [seats, setSeats] = useState<number | null>(null);
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const [err, setErr] = useState<string | null>(null);
  const account = useAccount();

  const setTab = (t: Tab) => {
    setTabState(t);
    window.history.replaceState(null, "", t === "home" ? window.location.pathname : `#${t}`);
  };

  useEffect(() => {
    api
      .config()
      .then(setConfig)
      .catch(() => setErr("Backend not reachable. Set VITE_API_BASE to your OneSeat API."));
    api.stats().then((s) => setSeats(s.seats)).catch(() => undefined);
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  return (
    <div className="app">
      <header>
        <div className="brand" onClick={() => setTab("home")}>
          <span className="logo">🪑</span> OneSeat
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t === "verify" ? "verify a draw" : t === "account" ? (account.profile ? `👤 ${short(account.profile.agentAddress)}` : "verify with self") : t}
            </button>
          ))}
        </nav>
        {config && <span className="net">{config.network}</span>}
      </header>

      {err && <div className="banner warn">{err}</div>}

      <main>
        {tab === "home" && <Home seats={seats} onStart={() => setTab("giveaways")} onVerify={() => setTab("account")} />}
        {tab === "giveaways" && <Giveaways config={config} account={account} onLogin={() => setTab("account")} />}
        {tab === "polls" && <Polls config={config} account={account} onLogin={() => setTab("account")} />}
        {tab === "verify" && <Verify config={config} />}
        {tab === "host" && <Host config={config} />}
        {tab === "account" && <AccountView config={config} account={account} />}
      </main>

      <footer>
        One verified person, one seat · gated by Self Agent ID · payments over x402 on Celo
      </footer>
    </div>
  );
}

const SETTLEMENTS = [
  { what: "Join (activate seat)", amount: "0.10 USDC", tx: "0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62" },
  { what: "Enter a giveaway", amount: "0.02 USDC", tx: "0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c" },
];
const celoscan = (tx: string) => `https://celoscan.io/tx/${tx}`;

/** Format a prize in whatever stablecoin funded it (prizes are decoupled from the USDC join token). */
function formatPrize(config: ApiConfig, token: string, prize: bigint): string {
  const t = token.toLowerCase();
  for (const [symbol, info] of Object.entries(config.stables ?? {})) {
    if (info.address.toLowerCase() === t) return `${formatUnits(prize, info.decimals)} ${symbol}`;
  }
  if (t === config.usdc.address.toLowerCase()) return `${formatUnits(prize, config.usdc.decimals)} ${config.usdc.name}`;
  return prize.toString();
}

function Home({ seats, onStart, onVerify }: { seats: number | null; onStart: () => void; onVerify: () => void }) {
  return (
    <section className="hero">
      <span className="eyebrow">Self Agent ID · x402 · Celo mainnet</span>
      <h1>One human.<br /><span className="hl">One seat.</span></h1>
      <p className="lede">
        OneSeat is a Self-gated, x402-metered access layer. A verified, human-backed agent gets exactly{" "}
        <strong>one seat</strong> and pays a tiny fee over <strong>x402</strong> to be served - so bots and
        multi-wallet farmers can't sweep a prize or stuff a vote. <strong>Self decides who is served; x402
        meters every action.</strong>
      </p>

      <div className="row">
        <button className="primary" onClick={onStart}>Browse live giveaways</button>
        <button onClick={onVerify}>Verify with Self</button>
        {seats !== null && (
          <span className="stat"><b>{seats}</b> seat{seats === 1 ? "" : "s"} activated</span>
        )}
      </div>

      <div className="flow">
        <div className="step">
          <div className="num">1</div>
          <h4>Prove a unique human</h4>
          <p>An agent presents its Self Agent ID. No valid ID, no service - the door answers 401. One human nullifier, one seat.</p>
        </div>
        <div className="step">
          <div className="num">2</div>
          <h4>Pay over x402</h4>
          <p>Activating a seat and entering a giveaway each settle a small USDC payment over x402 on Celo - gasless for the agent, metered per action.</p>
        </div>
        <div className="step">
          <div className="num">3</div>
          <h4>Play, then verify</h4>
          <p>Enter raffles and vote, one per person across any wallet. Winners are drawn from a future block and recomputed in your browser.</p>
        </div>
      </div>

      <div className="proof">
        <p className="label">Live on-chain settlements</p>
        <div className="proof-rows">
          {SETTLEMENTS.map((s) => (
            <div className="proof-row" key={s.tx}>
              <span className="what"><span className="dot" /> {s.what}</span>
              <span className="amt">{s.amount}</span>
              <a className="tx" href={celoscan(s.tx)} target="_blank" rel="noreferrer">
                {s.tx.slice(0, 10)}…{s.tx.slice(-8)} ↗
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function useGiveaways(config: ApiConfig | null) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!config?.giveaway) return;
    const pc = publicClientFor(config.chainId);
    const addr = config.giveaway as Address;
    setLoading(true);
    (async () => {
      const next = (await pc.readContract({ address: addr, abi: giveawayAbi, functionName: "nextId" })) as bigint;
      const ids: bigint[] = [];
      for (let i = next - 1n; i >= 1n && ids.length < 20; i--) ids.push(i);
      const rows = await Promise.all(
        ids.map(async (id) => {
          const g = (await pc.readContract({ address: addr, abi: giveawayAbi, functionName: "getGiveaway", args: [id] })) as any;
          const meta = await api.giveaway(Number(id)).catch(() => null);
          return { id: Number(id), host: g[0], token: g[1], prize: g[2], winnerCount: g[3], rule: g[4], entryMode: g[5], drawBlock: g[6], state: g[7], entrantCount: g[8], title: meta?.title, description: meta?.description };
        })
      );
      setItems(rows);
      setLoading(false);
    })().catch(() => setLoading(false));
  }, [config?.giveaway, config?.chainId]);
  return { items, loading };
}

function Giveaways({ config, account, onLogin }: { config: ApiConfig | null; account: AccountState; onLogin: () => void }) {
  const { items, loading } = useGiveaways(config);
  const [notes, setNotes] = useState<Record<number, string>>({});
  if (!config?.giveaway) return <Empty what="giveaway contract" />;
  if (loading) return <p className="muted">Loading giveaways…</p>;
  if (items.length === 0) return <p className="muted">No giveaways yet. Host one from the Host tab.</p>;

  async function enter(id: number) {
    if (!account.accountKey) return onLogin();
    setNotes((n) => ({ ...n, [id]: "Entering…" }));
    try {
      const r = await api.enter(account.accountKey, id);
      setNotes((n) => ({ ...n, [id]: r.ok ? "✅ You're in! Your entry is committed on-chain shortly." : REASON[r.reason ?? ""] ?? "Could not enter." }));
    } catch (e: any) {
      setNotes((n) => ({ ...n, [id]: `⚠️ ${e.message}` }));
    }
  }

  return (
    <>
      <div className="section-head">
        <h2>Live giveaways</h2>
        <p>One seat per person, even across many wallets. A verified agent pays a small x402 fee to enter; the web path enters with one tap.</p>
      </div>
      <section className="list">
      {!account.profile && (
        <p className="muted small">
          <a href="#account" onClick={(e) => { e.preventDefault(); onLogin(); }}>Verify with Self</a> or log in to enter with one tap.
        </p>
      )}
      {items.map((g) => {
        const canTap = g.state === 0 && g.entryMode === EntryMode.OffChainTap;
        return (
          <div className="row-card" key={g.id}>
            <div>
              <h3>🎁 {g.title || `Giveaway #${g.id}`}</h3>
              {g.description && <p className="muted">{g.description}</p>}
              <p className="meta">
                Prize {formatPrize(config, g.token, g.prize)} · {ruleName[g.rule]} · {g.winnerCount} winner(s) · {g.entrantCount.toString()} entrant(s)
              </p>
              {notes[g.id] && <p className="small status">{notes[g.id]}</p>}
            </div>
            <div className="row-actions">
              <span className={`pill s${g.state}`}>{stateName[g.state]}</span>
              {canTap && <button className="primary" onClick={() => enter(g.id)}>Enter</button>}
            </div>
          </div>
        );
      })}
      </section>
    </>
  );
}

function Polls({ config, account, onLogin }: { config: ApiConfig | null; account: AccountState; onLogin: () => void }) {
  const [items, setItems] = useState<any[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!config?.poll) return;
    const pc = publicClientFor(config.chainId);
    const addr = config.poll as Address;
    (async () => {
      const next = (await pc.readContract({ address: addr, abi: pollAbi, functionName: "nextId" })) as bigint;
      const ids: bigint[] = [];
      for (let i = next - 1n; i >= 1n && ids.length < 20; i--) ids.push(i);
      const rows = await Promise.all(
        ids.map(async (id) => {
          const p = (await pc.readContract({ address: addr, abi: pollAbi, functionName: "getPoll", args: [id] })) as any;
          const tally = (await pc.readContract({ address: addr, abi: pollAbi, functionName: "getTally", args: [id] })) as bigint[];
          const meta = await api.poll(Number(id)).catch(() => null);
          return { id: Number(id), numOptions: p[1], mode: p[3], closed: p[5], votes: Number(p[4]), tally: tally.map(Number), question: meta?.question, options: meta?.options };
        })
      );
      setItems(rows);
    })().catch(() => undefined);
  }, [config?.poll, config?.chainId]);

  async function vote(id: number, option: number) {
    if (!account.accountKey) return onLogin();
    setNotes((n) => ({ ...n, [id]: "Voting…" }));
    try {
      const r = await api.vote(account.accountKey, id, option);
      setNotes((n) => ({ ...n, [id]: r.ok ? "✅ Vote counted. It is committed on-chain shortly." : REASON[r.reason ?? ""] ?? "Could not vote." }));
    } catch (e: any) {
      setNotes((n) => ({ ...n, [id]: `⚠️ ${e.message}` }));
    }
  }

  if (!config?.poll) return <Empty what="poll contract" />;
  if (items.length === 0) return <p className="muted">No polls yet.</p>;
  return (
    <>
      <div className="section-head">
        <h2>Polls</h2>
        <p>One vote per verified person. Tap to cast; the backend commits it on-chain with the one-seat rule.</p>
      </div>
      <section className="list">
      {items.map((p) => {
        const total = p.votes || 1;
        const canTap = !p.closed && p.mode === PollMode.OffChainTap;
        return (
          <div className="row-card col" key={p.id}>
            <h3>🗳️ {p.question || `Poll #${p.id}`}</h3>
            <p className="meta">{p.closed ? "closed" : "open"} · {p.votes} vote(s)</p>
            <div className="bars">
              {(p.options || p.tally.map((_: number, i: number) => `Option ${i}`)).map((label: string, i: number) => (
                <div className="bar-row" key={i}>
                  <span className="bar-label">{label}</span>
                  <div className="bar"><div className="fill" style={{ width: `${((p.tally[i] || 0) / total) * 100}%` }} /></div>
                  <span className="bar-n">{p.tally[i] || 0}</span>
                  {canTap && <button className="vote" onClick={() => vote(p.id, i)}>Vote</button>}
                </div>
              ))}
            </div>
            {notes[p.id] && <p className="small status">{notes[p.id]}</p>}
          </div>
        );
      })}
      </section>
    </>
  );
}

function Verify({ config }: { config: ApiConfig | null }) {
  const [id, setId] = useState("1");
  const [result, setResult] = useState<null | { match: boolean; seed: string; winners: string[]; recomputed: string[] }>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    if (!config?.giveaway) return;
    setBusy(true);
    setMsg(null);
    setResult(null);
    try {
      const pc = publicClientFor(config.chainId);
      const addr = config.giveaway as Address;
      const gid = BigInt(Number(id));
      const g = (await pc.readContract({ address: addr, abi: giveawayAbi, functionName: "getGiveaway", args: [gid] })) as any;
      if (g[7] !== 1) throw new Error("This giveaway is not resolved yet.");
      const entrants = (await pc.readContract({ address: addr, abi: giveawayAbi, functionName: "getEntrants", args: [gid] })) as string[];
      const logs = await pc.getLogs({ address: addr, event: giveawayAbi.find((x: any) => x.type === "event" && x.name === "Resolved") as any, args: { id: gid }, fromBlock: 0n, toBlock: "latest" });
      if (logs.length === 0) throw new Error("No Resolved event found for this id.");
      const ev: any = logs[logs.length - 1];
      const seed = ev.args.seed as `0x${string}`;
      const winners = ev.args.winners as string[];
      const recomputed = recomputeWinners(entrants, BigInt(seed), g[4], g[3]);
      setResult({ match: sameAddresses(winners, recomputed), seed, winners, recomputed });
    } catch (e: any) {
      setMsg(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Verify a draw</h2>
      <p className="muted">Recompute a resolved giveaway's winners from the fixed entrants and the on-chain seed, right here in your browser.</p>
      <div className="row">
        <input value={id} onChange={(e) => setId(e.target.value)} placeholder="giveaway id" />
        <button className="primary" disabled={busy || !config?.giveaway} onClick={run}>Recompute</button>
      </div>
      {msg && <p className="warn">{msg}</p>}
      {result && (
        <div className={`verdict ${result.match ? "ok" : "bad"}`}>
          <strong>{result.match ? "✅ Fair draw - recomputation matches the chain." : "❌ Mismatch!"}</strong>
          <p className="mono">seed {result.seed.slice(0, 18)}…</p>
          <p className="mono">winners: {result.winners.map(short).join(", ")}</p>
        </div>
      )}
    </section>
  );
}

function Host({ config }: { config: ApiConfig | null }) {
  const [account, setAccount] = useState<Address | null>(null);
  const [wallet, setWallet] = useState<any>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Giveaway form
  const [prize, setPrize] = useState("1");
  const [winners, setWinners] = useState("1");
  const [rule, setRule] = useState<number>(Rule.Random);
  const [drawIn, setDrawIn] = useState("500");

  // Poll form
  const [options, setOptions] = useState("3");
  const [closeIn, setCloseIn] = useState("5000");

  const dec = config?.usdc.decimals ?? 6;

  async function connect() {
    if (!config) return;
    const { address, walletClient } = await connectWallet(config.chainId);
    setAccount(address);
    setWallet(walletClient);
  }

  async function createGiveaway() {
    if (!config?.giveaway || !wallet || !account) return;
    setStatus("Approving prize…");
    try {
      const pc = publicClientFor(config.chainId);
      const token = config.usdc.address as Address;
      const amount = parseUnits(prize, dec);
      const giv = config.giveaway as Address;
      const allowance = (await pc.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, giv] })) as bigint;
      if (allowance < amount) {
        const h = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [giv, amount], account, chain: wallet.chain });
        await pc.waitForTransactionReceipt({ hash: h });
      }
      setStatus("Creating giveaway…");
      const block = await pc.getBlockNumber();
      const drawBlock = block + BigInt(Number(drawIn));
      const h2 = await wallet.writeContract({
        address: giv,
        abi: giveawayAbi,
        functionName: "createGiveaway",
        args: [token, amount, Number(winners), rule, EntryMode.OffChainTap, drawBlock],
        account,
        chain: wallet.chain,
      });
      await pc.waitForTransactionReceipt({ hash: h2 });
      setStatus(`✅ Giveaway created - tx ${short(h2)}`);
    } catch (e: any) {
      setStatus(`⚠️ ${e.shortMessage || e.message || e}`);
    }
  }

  async function createPoll() {
    if (!config?.poll || !wallet || !account) return;
    setStatus("Creating poll…");
    try {
      const pc = publicClientFor(config.chainId);
      const block = await pc.getBlockNumber();
      const closeBlock = block + BigInt(Number(closeIn));
      const h = await wallet.writeContract({
        address: config.poll as Address,
        abi: pollAbi,
        functionName: "createPoll",
        args: [Number(options), closeBlock, PollMode.OffChainTap],
        account,
        chain: wallet.chain,
      });
      await pc.waitForTransactionReceipt({ hash: h });
      setStatus(`✅ Poll created - tx ${short(h)}`);
    } catch (e: any) {
      setStatus(`⚠️ ${e.shortMessage || e.message || e}`);
    }
  }

  if (!config) return <p className="muted">Loading…</p>;

  return (
    <section className="panel">
      <h2>Host</h2>
      {!account ? (
        <button className="primary" onClick={connect}>Connect wallet</button>
      ) : (
        <p className="muted">Connected {short(account)} on {config.network}</p>
      )}

      <div className="forms">
        <div className="form">
          <h3>New giveaway</h3>
          <label>Prize ({config.usdc.name})<input value={prize} onChange={(e) => setPrize(e.target.value)} /></label>
          <label>Winners<input value={winners} onChange={(e) => setWinners(e.target.value)} /></label>
          <label>Rule
            <select value={rule} onChange={(e) => setRule(Number(e.target.value))}>
              <option value={Rule.Random}>Random</option>
              <option value={Rule.FirstN}>First N</option>
              <option value={Rule.SplitEqually}>Split equally</option>
            </select>
          </label>
          <label>Draw in (blocks)<input value={drawIn} onChange={(e) => setDrawIn(e.target.value)} /></label>
          <button className="primary" disabled={!account} onClick={createGiveaway}>Create & fund</button>
        </div>

        <div className="form">
          <h3>New poll</h3>
          <label>Options (2-32)<input value={options} onChange={(e) => setOptions(e.target.value)} /></label>
          <label>Close in (blocks)<input value={closeIn} onChange={(e) => setCloseIn(e.target.value)} /></label>
          <button className="primary" disabled={!account} onClick={createPoll}>Create poll</button>
        </div>
      </div>

      {status && <p className="status">{status}</p>}
      <p className="muted small">
        Giveaways and polls are created in off-chain-tap mode: verified people join through the OneSeat API
        (Self + x402), and the backend commits their entries/votes on-chain with the one-seat rule.
      </p>
    </section>
  );
}

function Empty({ what }: { what: string }) {
  return <p className="muted">No {what} configured. Set the deployed address in the backend and reload.</p>;
}
