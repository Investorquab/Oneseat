import { useEffect, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { api, type ApiConfig } from "./api.js";
import { publicClientFor, connectWallet, short } from "./wallet.js";
import { giveawayAbi, pollAbi, erc20Abi, Rule, EntryMode, PollMode, ruleName, stateName } from "./abi.js";
import { recomputeWinners, sameAddresses } from "./draw.js";
import { AccountView, useAccount, type AccountState } from "./Account.js";

type Tab = "giveaways" | "polls" | "verify" | "host" | "account";
const TABS: Tab[] = ["giveaways", "polls", "verify", "host", "account"];
const TAB_LABEL: Record<Tab, string> = {
  giveaways: "Giveaways",
  polls: "Polls",
  verify: "Verify a draw",
  host: "Host",
  account: "Account",
};
const PORTRAITS = [
  "https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=500&h=640&fit=crop&q=70",
  "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500&h=640&fit=crop&q=70",
  "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=500&h=640&fit=crop&q=70",
  "https://images.unsplash.com/photo-1600486913747-55e5470d6f40?w=500&h=640&fit=crop&q=70",
];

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
  const [err, setErr] = useState<string | null>(null);
  const account = useAccount();
  const [view, setView] = useState<"landing" | "app">(() =>
    /^#(app|giveaways|polls|verify|host|account)/.test(window.location.hash) ? "app" : "landing"
  );

  useEffect(() => {
    api
      .config()
      .then(setConfig)
      .catch(() => setErr("Backend not reachable. Set VITE_API_BASE to your OneSeat API."));
    api.stats().then((s) => setSeats(s.seats)).catch(() => undefined);
  }, []);

  const openApp = () => {
    setView("app");
    window.history.replaceState(null, "", "#app");
    window.scrollTo(0, 0);
  };
  const goHome = () => {
    setView("landing");
    window.history.replaceState(null, "", window.location.pathname);
    window.scrollTo(0, 0);
  };

  if (view === "landing") return <Landing seats={seats} onOpenApp={openApp} />;
  return <AppShell config={config} seats={seats} account={account} err={err} onHome={goHome} />;
}

function AppShell({
  config,
  account,
  err,
  onHome,
}: {
  config: ApiConfig | null;
  seats: number | null;
  account: AccountState;
  err: string | null;
  onHome: () => void;
}) {
  // Sign-in-first: an unverified visitor lands on the verify screen; once signed in, on giveaways.
  const [tab, setTab] = useState<Tab>(account.accountKey ? "giveaways" : "account");

  return (
    <div className="app">
      <header className="appbar">
        <div className="wrap">
          <div className="brand" onClick={onHome}>
            <span className="logo">1</span> OneSeat
          </div>
          <nav>
            {TABS.filter((t) => t !== "account").map((t) => (
              <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                {TAB_LABEL[t]}
              </button>
            ))}
          </nav>
          <div className="right">
            {config && <span className="net">{config.network}</span>}
            <button className="account-chip" onClick={() => setTab("account")}>
              {account.profile ? short(account.profile.agentAddress) : "Verify with Self"}
            </button>
          </div>
        </div>
      </header>

      {err && <div className="banner warn">{err}</div>}

      <main className="app-main">
        {tab === "giveaways" && <Giveaways config={config} account={account} onLogin={() => setTab("account")} />}
        {tab === "polls" && <Polls config={config} account={account} onLogin={() => setTab("account")} />}
        {tab === "verify" && <Verify config={config} />}
        {tab === "host" && <Host config={config} />}
        {tab === "account" && <AccountView config={config} account={account} />}
      </main>

      <footer className="app-foot">One verified human, one seat · Self Agent ID · x402 on Celo</footer>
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

const REPO = "https://github.com/Investorquab/Oneseat";

function Pass({ seats }: { seats: number | null }) {
  return (
    <div className="pass">
      <div className="pass-top"><span>OneSeat · pass</span><span>Celo mainnet</span></div>
      <div className="seat">Seat <b>#263</b></div>
      <div className="who">0x8270…7F4e · human verified</div>
      <div className="ledger">
        <div className="lrow"><span className="k">Self Agent ID</span><span className="v ok">verified ✓</span></div>
        <div className="lrow"><span className="k">x402 join</span><span className="v">0.10 USDC ✓</span></div>
        <div className="lrow"><span className="k">Seats activated</span><span className="v">{seats ?? "-"}</span></div>
      </div>
      <div className="pass-chip">one human · one seat</div>
    </div>
  );
}

function Landing({ seats, onOpenApp }: { seats: number | null; onOpenApp: () => void }) {
  return (
    <div className="landing">
      <header className="lhead">
        <div className="wrap">
          <div className="brand" onClick={() => window.scrollTo({ top: 0 })}>
            <span className="logo">1</span> OneSeat
          </div>
          <nav>
            <a href={REPO} target="_blank" rel="noreferrer">Docs</a>
            <a href="#app" onClick={(e) => { e.preventDefault(); onOpenApp(); }}>Giveaways</a>
            <button className="btn primary sm" onClick={onOpenApp}>Open app</button>
          </nav>
        </div>
      </header>

      <section className="hero">
        <div className="wrap hero-grid">
          <div>
            <span className="eyebrow"><span className="d" />Self Agent ID · x402 · Celo mainnet</span>
            <h1>One human.<br /><span className="mark">One seat.</span></h1>
            <p className="lede">
              OneSeat is a Self-gated, x402-metered access layer. A verified, human-backed agent gets exactly{" "}
              <strong>one seat</strong> and pays a tiny fee over <strong>x402</strong> to be served. Bots and
              multi-wallet farmers never get in.
            </p>
            <div className="cta-row">
              <button className="btn primary" onClick={onOpenApp}>Open the app →</button>
              <button className="btn ghost" onClick={onOpenApp}>Verify with Self</button>
            </div>
            <div className="trust">
              <span><span className="d" />Self decides who is served</span>
              <span><span className="d" />x402 meters every action</span>
              <span><span className="d" />Live on Celo mainnet</span>
            </div>
          </div>
          <div className="hero-visual"><Pass seats={seats} /></div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Sybil resistance</span>
            <h2>Fifty wallets. One seat.</h2>
            <p>
              Every entrant proves a real, unique human with Self Agent ID. The human nullifier binds one seat
              to the person behind the agent, so no one farms a drop with a wallet army.
            </p>
          </div>
          <div className="gallery">
            {PORTRAITS.map((src, i) => (
              <div className="portrait" key={i}>
                <img src={src} alt="" loading="lazy" />
                <span className="tag">1 seat</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">How it works</span>
            <h2>Served, paid, or turned away.</h2>
            <p>Self decides who is served; x402 meters each action; the one-seat rule keeps it one per human.</p>
          </div>
          <div className="agent-cards">
            <div className="acard">
              <div className="ic">🛂</div>
              <h3>Self Agent ID</h3>
              <p>An agent presents its Self Agent ID. No valid ID, no service.</p>
              <div className="chips"><span className="chip bad">401 · no ID</span><span className="chip ok">verified · served</span></div>
            </div>
            <div className="acard">
              <div className="ic">💸</div>
              <h3>x402 on Celo</h3>
              <p>Activating a seat and entering a giveaway each settle a tiny USDC payment, gasless for the agent.</p>
              <div className="chips"><span className="chip neutral">join · 0.10</span><span className="chip neutral">enter · 0.02</span><span className="chip ok">settled</span></div>
            </div>
            <div className="acard">
              <div className="ic">🎟️</div>
              <h3>One seat</h3>
              <p>One human nullifier, one seat, across any number of wallets. Winners from a future block.</p>
              <div className="chips"><span className="chip ok">1 human · 1 seat</span><span className="chip neutral">provably fair</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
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
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Built on open rails</span>
            <h2>Standards, not lock-in.</h2>
          </div>
          <div className="rails">
            <div className="rail"><span className="rd">🛂</span><div>Self Agent ID<small>proves the human</small></div></div>
            <div className="rail"><span className="rd">⚡</span><div>x402<small>meters the payment</small></div></div>
            <div className="rail"><span className="rd">🌿</span><div>Celo<small>settles on mainnet</small></div></div>
            <div className="rail"><span className="rd">🔖</span><div>ERC-8021<small>attribution tag</small></div></div>
          </div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Before you enter</span>
            <h2>Questions.</h2>
          </div>
          <div className="faq">
            <details>
              <summary>Do I need a wallet?</summary>
              <p>No. Verify once with Self (one passport scan) and you get a OneSeat account you can use on any device and in Telegram. Prizes are swept to a payout address you choose.</p>
            </details>
            <details>
              <summary>How is it one per person?</summary>
              <p>Self returns a human nullifier unique to the real person. OneSeat binds one seat to that nullifier, so many wallets or agents still collapse to a single seat.</p>
            </details>
            <details>
              <summary>What does x402 pay for?</summary>
              <p>Activating your seat and entering a giveaway each settle a tiny USDC payment over x402 on Celo, gasless for the agent. A failed action is never charged.</p>
            </details>
            <details>
              <summary>Are draws fair?</summary>
              <p>Winners are drawn from a future block hash fixed before it exists. You can recompute any resolved draw yourself in the browser from the Verify tab.</p>
            </details>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <div className="cta-band">
            <div>
              <h2>Claim your seat.</h2>
              <p>Verify once, get one seat, and enter live giveaways and polls on Celo.</p>
            </div>
            <button className="btn dark" onClick={onOpenApp}>Open the app →</button>
          </div>
        </div>
      </section>

      <footer className="lfoot">
        <div className="wrap">
          <div>
            <div className="brand"><span className="logo">1</span> OneSeat</div>
            <p className="credit">One verified human, one seat · Self Agent ID · x402 on Celo</p>
          </div>
          <div className="links">
            <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            <a href="#app" onClick={(e) => { e.preventDefault(); onOpenApp(); }}>Open app</a>
            <a href="https://celoscan.io/" target="_blank" rel="noreferrer">Celoscan</a>
          </div>
        </div>
        <div className="wrap"><p className="credit">Photographs from Unsplash.</p></div>
      </footer>
    </div>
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
