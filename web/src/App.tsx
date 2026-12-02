import { useEffect, useState } from "react";
import { parseUnits, type Address } from "viem";
import { api, type ApiConfig } from "./api.js";
import { publicClientFor, connectWallet, short } from "./wallet.js";
import { giveawayAbi, pollAbi, erc20Abi, Rule, EntryMode, PollMode, ruleName, stateName } from "./abi.js";
import { recomputeWinners, sameAddresses } from "./draw.js";

type Tab = "home" | "giveaways" | "polls" | "verify" | "host";

export function App() {
  const [config, setConfig] = useState<ApiConfig | null>(null);
  const [seats, setSeats] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .config()
      .then(setConfig)
      .catch(() => setErr("Backend not reachable. Set VITE_API_BASE to your OneSeat API."));
    api.stats().then((s) => setSeats(s.seats)).catch(() => undefined);
  }, []);

  return (
    <div className="app">
      <header>
        <div className="brand" onClick={() => setTab("home")}>
          <span className="logo">🪑</span> OneSeat
        </div>
        <nav>
          {(["home", "giveaways", "polls", "verify", "host"] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t === "verify" ? "verify a draw" : t}
            </button>
          ))}
        </nav>
        {config && <span className="net">{config.network}</span>}
      </header>

      {err && <div className="banner warn">{err}</div>}

      <main>
        {tab === "home" && <Home seats={seats} onStart={() => setTab("giveaways")} />}
        {tab === "giveaways" && <Giveaways config={config} />}
        {tab === "polls" && <Polls config={config} />}
        {tab === "verify" && <Verify config={config} />}
        {tab === "host" && <Host config={config} />}
      </main>

      <footer>
        One verified person, one seat · gated by Self Agent ID · payments over x402 on Celo
      </footer>
    </div>
  );
}

function Home({ seats, onStart }: { seats: number | null; onStart: () => void }) {
  return (
    <section className="hero">
      <h1>One verified person, one seat.</h1>
      <p className="lede">
        Fair giveaways and polls on Celo where fifty wallets collapse to a single seat. Each entrant proves
        a real, unique person with <strong>Self Agent ID</strong> - so bots and multi-wallet farmers can't
        sweep the prize or stuff the vote.
      </p>
      <div className="cards">
        <div className="card">
          <h3>1 · Join once</h3>
          <p>Your agent proves a Self Agent ID and makes a one-time x402 payment. That binds one seat to the real human behind it.</p>
        </div>
        <div className="card">
          <h3>2 · Enter or vote</h3>
          <p>Claim a giveaway or cast a vote - one per person, even across many wallets. Everything settles on Celo mainnet.</p>
        </div>
        <div className="card">
          <h3>3 · Verify the draw</h3>
          <p>Winners are drawn from a future block hash and fixed before it exists. Recompute any result yourself in the browser.</p>
        </div>
      </div>
      <div className="row">
        <button className="primary" onClick={onStart}>Browse giveaways</button>
        {seats !== null && <span className="stat">🪑 {seats} seats activated</span>}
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

function Giveaways({ config }: { config: ApiConfig | null }) {
  const { items, loading } = useGiveaways(config);
  if (!config?.giveaway) return <Empty what="giveaway contract" />;
  if (loading) return <p className="muted">Loading giveaways…</p>;
  if (items.length === 0) return <p className="muted">No giveaways yet. Host one from the Host tab.</p>;
  return (
    <section className="list">
      {items.map((g) => (
        <div className="row-card" key={g.id}>
          <div>
            <h3>🎁 {g.title || `Giveaway #${g.id}`}</h3>
            {g.description && <p className="muted">{g.description}</p>}
            <p className="meta">
              Prize {g.prize.toString()} · {ruleName[g.rule]} · {g.winnerCount} winner(s) · {g.entrantCount.toString()} entrant(s)
            </p>
          </div>
          <span className={`pill s${g.state}`}>{stateName[g.state]}</span>
        </div>
      ))}
    </section>
  );
}

function Polls({ config }: { config: ApiConfig | null }) {
  const [items, setItems] = useState<any[]>([]);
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
          return { id: Number(id), numOptions: p[1], closed: p[5], votes: Number(p[4]), tally: tally.map(Number), question: meta?.question, options: meta?.options };
        })
      );
      setItems(rows);
    })().catch(() => undefined);
  }, [config?.poll, config?.chainId]);

  if (!config?.poll) return <Empty what="poll contract" />;
  if (items.length === 0) return <p className="muted">No polls yet.</p>;
  return (
    <section className="list">
      {items.map((p) => {
        const total = p.votes || 1;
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
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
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
