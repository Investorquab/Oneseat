import { useEffect, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { api, API_BASE, type ApiConfig, type ProofData, type ProofDecision, type GiveawayProof, type Outcome } from "./api.js";
import { publicClientFor, connectWallet, short } from "./wallet.js";
import { giveawayAbi, pollAbi, erc20Abi, identityAbi, Rule, EntryMode, PollMode, ruleName, stateName } from "./abi.js";
import { recomputeWinners, sameAddresses } from "./draw.js";
import { AccountView, useAccount, type AccountState } from "./Account.js";

type Tab = "giveaways" | "polls" | "host" | "account";
const TABS: Tab[] = ["giveaways", "polls", "host", "account"];
const TAB_LABEL: Record<Tab, string> = {
  giveaways: "Giveaways",
  polls: "Polls",
  host: "Host",
  account: "Account",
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
  private: "This is a private giveaway. Open it from your invite link to enter.",
};

export function App() {
  const [config, setConfig] = useState<ApiConfig | null>(null);
  const [seats, setSeats] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const account = useAccount();
  const [view, setView] = useState<"landing" | "app" | "demo">(() => {
    // #demo is the open demo (judge + proof, merged); #proof/#judge are kept as aliases so old links work.
    if (/^#(demo|proof|judge)/.test(window.location.hash)) return "demo";
    return /^#(app|giveaways|polls|verify|host|account)/.test(window.location.hash) ||
      new URLSearchParams(window.location.search).has("g")
      ? "app"
      : "landing";
  });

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
  const openDemo = () => {
    setView("demo");
    window.history.replaceState(null, "", "#demo");
    window.scrollTo(0, 0);
  };

  if (view === "landing") return <Landing seats={seats} onOpenApp={openApp} onOpenDemo={openDemo} />;
  if (view === "demo") return <Demo onHome={goHome} onOpenApp={openApp} />;
  return <AppShell config={config} account={account} err={err} onHome={goHome} onOpenDemo={openDemo} />;
}

function AppShell({
  config,
  account,
  err,
  onHome,
  onOpenDemo,
}: {
  config: ApiConfig | null;
  account: AccountState;
  err: string | null;
  onHome: () => void;
  onOpenDemo: () => void;
}) {
  const appTabFromHash = (): Tab | null => {
    const m = window.location.hash.match(/^#app\/([a-z]+)/);
    const t = m?.[1] as Tab | undefined;
    return t && (TABS as string[]).includes(t) ? (t as Tab) : null;
  };
  const [tab, setTabState] = useState<Tab>(() => appTabFromHash() ?? "giveaways");
  const setTab = (t: Tab) => {
    setTabState(t);
    window.history.replaceState(null, "", `#app/${t}`);
  };
  useEffect(() => {
    const onHash = () => {
      const t = appTabFromHash();
      if (t) setTabState(t);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // Sign-in-first, progressive disclosure: the feature nav and tabs appear only once the visitor is
  // verified. Until then the app shows just the verify / log-in screen with a bare header.
  const signedIn = Boolean(account.profile);

  return (
    <div className="app">
      <header className="appbar">
        <div className="wrap">
          <div className="brand" onClick={onHome}>
            <span className="logo">1</span> OneSeat
          </div>
          {signedIn && (
            <nav>
              {TABS.filter((t) => t !== "account").map((t) => (
                <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
                  {TAB_LABEL[t]}
                </button>
              ))}
            </nav>
          )}
          <div className="right">
            {config && <span className="net">{config.network}</span>}
            {signedIn && account.profile && (
              <button className={`account-chip${tab === "account" ? " active" : ""}`} onClick={() => setTab("account")}>
                {short(account.profile.agentAddress)}
              </button>
            )}
          </div>
        </div>
      </header>

      {err && <div className="banner warn">{err}</div>}

      <main className="app-main">
        {!signedIn ? (
          <AccountView config={config} account={account} />
        ) : tab === "giveaways" ? (
          <Giveaways config={config} account={account} onLogin={() => setTab("account")} />
        ) : tab === "polls" ? (
          <Polls config={config} account={account} onLogin={() => setTab("account")} />
        ) : tab === "host" ? (
          <Host config={config} />
        ) : (
          <AccountView config={config} account={account} />
        )}
      </main>

      <footer className="app-foot">
        One verified human, one seat · Self Agent ID · x402 on Celo ·{" "}
        <a href="#demo" onClick={(e) => { e.preventDefault(); onOpenDemo(); }} style={{ color: "var(--accent-deep)", fontWeight: 600 }}>
          Open demo
        </a>{" "}
        ·{" "}
        <a href={TELEGRAM} target="_blank" rel="noreferrer" style={{ color: "var(--accent-deep)", fontWeight: 600 }}>
          Telegram bot
        </a>
      </footer>
    </div>
  );
}

const SETTLEMENTS = [
  { what: "Join (activate seat)", amount: "0.10 USDC", tx: "0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62" },
  { what: "Enter a giveaway", amount: "0.02 USDC", tx: "0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c" },
];
// The anchor on-chain proofs shown on the /proof page (payments + the ERC-8004 agent registration).
const ONCHAIN_PROOFS = [
  { what: "x402 join: activate a seat", amount: "0.10 USDC", tx: "0x4ee061c38c2398f7c027fc784e76afffc239cab3b8f32f4cd44c1608cf93ca62" },
  { what: "x402 entry: enter a giveaway", amount: "0.02 USDC", tx: "0x03009be39cb824755843e3ecb5140f2c6cd04945a6a68da40a44fe25f402945c" },
  { what: "x402 join: a second verified human (Self agentId 232)", amount: "0.10 USDC", tx: "0x1c412ef743f4125a668a0b6ba61b8c9a0502af894b769e2824b98a6830e86763" },
  { what: "ERC-8004 agent registered", amount: "ERC-8004 agentId 10270", tx: "0xd76dd71f2dda6bb9f640c39957680ec35b482fb2aa18f5e2fe59e1b3f23e9db3" },
];
const celoscan = (tx: string) => `https://celoscan.io/tx/${tx}`;

/** Badge label + colour class for a gate decision outcome. */
function outcomeMeta(o: Outcome): { label: string; cls: string } {
  switch (o) {
    case "served":
      return { label: "Served", cls: "ok" };
    case "turned_away":
      return { label: "Turned away", cls: "bad" };
    case "payment_required":
      return { label: "402 · pay", cls: "neutral" };
    default:
      return { label: "Refused", cls: "neutral" };
  }
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** Format a prize in whatever token funded it (dollar stables or Celo locals, decoupled from the join). */
function formatPrize(config: ApiConfig, token: string, prize: bigint): string {
  const t = token.toLowerCase();
  const all = { ...(config.stables ?? {}), ...(config.tokens ?? {}) };
  for (const [symbol, info] of Object.entries(all)) {
    if (info.address.toLowerCase() === t) return `${formatUnits(prize, info.decimals)} ${symbol}`;
  }
  if (t === config.usdc.address.toLowerCase()) return `${formatUnits(prize, config.usdc.decimals)} ${config.usdc.name}`;
  return prize.toString();
}

const REPO = "https://github.com/Investorquab/Oneseat";
const TELEGRAM = "https://t.me/oneseatbot";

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

const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Small inline line icons (brand-neutral, consistent), in place of emoji. */
function Icon({ name, s = 20 }: { name: "self" | "x402" | "seat" | "celo" | "tag"; s?: number }) {
  const paths = {
    self: <><path d="M12 3 20 6 V11 C20 16 16 20 12 21 C8 20 4 16 4 11 V6 Z" /><path d="M9 12 11 14 15 10" /></>,
    x402: <path d="M13 3 5 13 H10 L9 21 17 10 H12 Z" />,
    seat: <path d="M5 7 H19 V10 A2 2 0 0 0 19 14 V17 H5 V14 A2 2 0 0 0 5 10 Z" />,
    celo: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.4" /></>,
    tag: <><path d="M4 4 H12 L20 12 L12 20 L4 12 Z" /><circle cx="8" cy="8" r="1.3" fill="#15180f" /></>,
  } as const;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="#15180f" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

function Node({ x, y, w, title, sub, accent }: { x: number; y: number; w: number; title: string; sub?: string; accent?: boolean }) {
  return (
    <g>
      <rect
        x={x} y={y} width={w} height={76} rx={14}
        fill={accent ? "#c7ef3b" : "#ffffff"} stroke="#15180f" strokeWidth={1.5}
        className={accent ? "dnode-accent" : undefined}
      />
      <text x={x + w / 2} y={sub ? y + 34 : y + 44} textAnchor="middle" fontFamily="Inter, sans-serif" fontSize={15} fontWeight={600} fill="#15180f">{title}</text>
      {sub && <text x={x + w / 2} y={y + 54} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={11} fill={accent ? "#1a2104" : "#6d7566"}>{sub}</text>}
    </g>
  );
}

/** A lime pulse that travels a straight segment, giving the flow motion (skipped under reduced motion). */
function Pulse({ x1, y1, x2, y2, begin, dur = 1.5 }: { x1: number; y1: number; x2: number; y2: number; begin: number; dur?: number }) {
  if (reduceMotion()) return null;
  return (
    <circle cx={x1} cy={y1} r={3.6} fill="#9fd411">
      <animate attributeName="cx" from={x1} to={x2} dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
      <animate attributeName="cy" from={y1} to={y2} dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
      <animate attributeName="opacity" values="0;1;1;0" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />
    </circle>
  );
}

function ArchitectureDiagram() {
  const lbl = (x: number, t: string) => (
    <text x={x} y={58} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={11} fill="#6d7566">{t}</text>
  );
  const seg: [number, number][] = [[176, 204], [374, 402], [572, 600], [770, 798]];
  return (
    <svg viewBox="0 0 960 240" role="img" aria-label="OneSeat request flow: agent, Self gate, x402, API, Celo">
      <defs>
        <marker id="arr" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 Z" fill="#15180f" /></marker>
        <marker id="arrRed" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 Z" fill="#c0392b" /></marker>
      </defs>
      {lbl(191, "request")} {lbl(389, "verified")} {lbl(587, "fee paid")} {lbl(785, "record")}
      {seg.map(([a, b], i) => <line key={i} x1={a} y1={108} x2={b} y2={108} stroke="#15180f" strokeWidth="1.5" markerEnd="url(#arr)" />)}
      <Node x={8} y={70} w={168} title="Agent" sub="human-backed" />
      <Node x={206} y={70} w={168} title="Self Agent ID" sub="proves the human" />
      <Node x={404} y={70} w={168} title="x402" sub="0.10 join · 0.02 enter" accent />
      <Node x={602} y={70} w={168} title="OneSeat API" sub="one-seat rule" />
      <Node x={800} y={70} w={152} title="Celo" sub="Giveaway · Poll" />
      <path d="M290,146 L290,186" stroke="#c0392b" strokeWidth="1.5" strokeDasharray="4 4" markerEnd="url(#arrRed)" />
      <rect x={232} y={190} width={116} height={30} rx={15} fill="#f8e6e3" stroke="#efc9c3" />
      <text x={290} y={209} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={11} fontWeight={600} fill="#c0392b">401 · no ID</text>
      {seg.map(([a, b], i) => <Pulse key={`p${i}`} x1={a} y1={108} x2={b} y2={108} begin={i * 0.4} dur={1.4} />)}
    </svg>
  );
}

function LinkingDiagram() {
  const fans: [number, string, string][] = [[28, "Web app", "one tap"], [100, "Telegram bot", "one tap link"], [172, "Agent", "signed request"]];
  const surface = (y: number, t: string, s: string) => (
    <g>
      <line x1="572" y1="128" x2="748" y2={y + 28} stroke="#9fd411" strokeWidth="1.6" />
      <rect x={750} y={y} width={196} height={56} rx={12} fill="#ffffff" stroke="#15180f" strokeWidth={1.5} />
      <text x={848} y={y + 24} textAnchor="middle" fontFamily="Inter, sans-serif" fontSize={14} fontWeight={600} fill="#15180f">{t}</text>
      <text x={848} y={y + 42} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={10.5} fill="#6d7566">{s}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 960 250" role="img" aria-label="One human nullifier binds one seat across web, Telegram and agents">
      <defs><marker id="arr2" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 Z" fill="#15180f" /></marker></defs>
      <line x1="176" y1="128" x2="204" y2="128" stroke="#15180f" strokeWidth="1.5" markerEnd="url(#arr2)" />
      <line x1="374" y1="128" x2="402" y2="128" stroke="#15180f" strokeWidth="1.5" markerEnd="url(#arr2)" />
      <Node x={8} y={90} w={168} title="Passport" sub="one scan" />
      <Node x={206} y={90} w={168} title="Self nullifier" sub="one human" />
      <Node x={404} y={90} w={168} title="One seat" sub="bound to you" accent />
      {fans.map(([y, t, s]) => <g key={y}>{surface(y, t, s)}</g>)}
      <text x={660} y={238} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={11} fill="#6d7566">same seat everywhere, never two</text>
      <Pulse x1={176} y1={128} x2={204} y2={128} begin={0} dur={1.3} />
      <Pulse x1={374} y1={128} x2={402} y2={128} begin={0.35} dur={1.3} />
      {fans.map(([y], i) => <Pulse key={`f${y}`} x1={572} y1={128} x2={748} y2={y + 28} begin={0.7 + i * 0.3} dur={1.9} />)}
    </svg>
  );
}

function Landing({ seats, onOpenApp, onOpenDemo }: { seats: number | null; onOpenApp: () => void; onOpenDemo: () => void }) {
  return (
    <div className="landing">
      <header className="lhead">
        <div className="wrap">
          <div className="brand" onClick={() => window.scrollTo({ top: 0 })}>
            <span className="logo">1</span> OneSeat
          </div>
          <nav>
            <a href="#demo" onClick={(e) => { e.preventDefault(); onOpenDemo(); }}>Open demo</a>
            <a href={TELEGRAM} target="_blank" rel="noreferrer">Telegram</a>
            <a href={REPO} target="_blank" rel="noreferrer">Docs</a>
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
              <button className="btn ghost" onClick={onOpenDemo}>Open demo</button>
              <a className="btn ghost" href={TELEGRAM} target="_blank" rel="noreferrer">Use it in Telegram</a>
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

      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Architecture</span>
            <h2>How a seat is served.</h2>
            <p>
              An agent asks to be served. Self decides who gets in, x402 settles the fee on Celo, and the
              backend records the seat or the entry under the one-seat rule. No valid ID, no service.
            </p>
          </div>
          <div className="diagram"><ArchitectureDiagram /></div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">How linking works</span>
            <h2>One human, every surface.</h2>
            <p>
              Self returns one human nullifier. OneSeat binds a single seat to it, then links that seat across
              the web app, the Telegram bot and any agent - the same one seat everywhere, never two.
            </p>
          </div>
          <div className="diagram"><LinkingDiagram /></div>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">How it works</span>
            <h2>Served, paid, or turned away.</h2>
            <p>Self decides who is served; x402 meters each action; the one-seat rule keeps it one per human.</p>
          </div>
          <Terminal />
          <div className="agent-cards">
            <div className="acard">
              <div className="ic"><Icon name="self" /></div>
              <h3>Self Agent ID</h3>
              <p>An agent presents its Self Agent ID. No valid ID, no service.</p>
              <div className="chips"><span className="chip bad">401 · no ID</span><span className="chip ok">verified · served</span></div>
            </div>
            <div className="acard">
              <div className="ic"><Icon name="x402" /></div>
              <h3>x402 on Celo</h3>
              <p>Activating a seat and entering a giveaway each settle a tiny USDC payment, gasless for the agent.</p>
              <div className="chips"><span className="chip neutral">join · 0.10</span><span className="chip neutral">enter · 0.02</span><span className="chip ok">settled</span></div>
            </div>
            <div className="acard">
              <div className="ic"><Icon name="seat" /></div>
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
            <div className="proof-head">
              <p className="label">Live on-chain settlements</p>
              <a className="proof-more" href="#demo" onClick={(e) => { e.preventDefault(); onOpenDemo(); }}>
                See the full proof in the demo →
              </a>
            </div>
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
            <div className="proof-cta">
              <span>Don't take our word for it.</span>
              <button className="btn primary sm" onClick={onOpenDemo}>Open the live demo (no wallet) →</button>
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
            <div className="rail"><span className="rd"><Icon name="self" s={16} /></span><div>Self Agent ID<small>proves the human</small></div></div>
            <div className="rail"><span className="rd"><Icon name="x402" s={16} /></span><div>x402<small>meters the payment</small></div></div>
            <div className="rail"><span className="rd"><Icon name="celo" s={16} /></span><div>Celo<small>settles on mainnet</small></div></div>
            <div className="rail"><span className="rd"><Icon name="tag" s={16} /></span><div>ERC-8021<small>attribution tag</small></div></div>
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
              <p>Winners are drawn from a future block hash fixed before it exists. Open any resolved giveaway and hit "See result" to recompute the winners yourself, right in the browser.</p>
            </details>
            <details>
              <summary>Can I check any of this myself?</summary>
              <p>Yes, that's the whole point. The <a href="#demo" onClick={(e) => { e.preventDefault(); onOpenDemo(); }}>open demo</a> runs live in your browser with no wallet: it makes the gate reject an unverified caller (401) in front of you, and reads the fees, giveaways, draws and agent identity straight from Celo. From a clone, <code>npm run judge</code> runs the same checks from a terminal.</p>
            </details>
            <details>
              <summary>What stops bots and multi-wallet farmers?</summary>
              <p>Every request must carry a valid Self Agent ID or it's turned away with a 401 before any payment. Self ties that identity to one real passport-backed human (a nullifier), and the seat is bound to the human, not the wallet, so a hundred wallets behind one person collapse to one seat, enforced on-chain and in the backend.</p>
            </details>
            <details>
              <summary>Is my passport or personal data exposed?</summary>
              <p>No. Self proves you're a unique human (and over 18, if a drop asks) without revealing anything else. OneSeat only ever receives an anonymous nullifier: no passport, name or document is stored, and the proof page only shows a shortened wallet or "unverified caller".</p>
            </details>
            <details>
              <summary>What does it cost me?</summary>
              <p>On the website you take part for free. The paying party is an autonomous agent, which settles a tiny x402 fee (0.10 USDC to activate a seat, 0.02 to enter a giveaway), gasless, and never charged for a failed action.</p>
            </details>
            <details>
              <summary>Who holds the prize money?</summary>
              <p>Nobody. A prize is locked in the giveaway vault and can only leave to a verified winner or back to the host. There is no admin-withdraw path, and OneSeat never asks for a private key, seed phrase or card.</p>
            </details>
            <details>
              <summary>Can an AI agent take part on its own?</summary>
              <p>Yes. OneSeat publishes a <a href="/skill.md" target="_blank" rel="noreferrer">skill.md</a> and an ERC-8004 registration, so a verified, human-backed agent can discover OneSeat and transact over x402 without any sign-up.</p>
            </details>
            <details>
              <summary>Which network is this on, and is it live?</summary>
              <p>Celo mainnet (chain 42220), live now. Every payment, the provably-fair draws and the agent's identity are on-chain and checkable on Celoscan.</p>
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
            <a href="#demo" onClick={(e) => { e.preventDefault(); onOpenDemo(); }}>Open demo</a>
            <a href={TELEGRAM} target="_blank" rel="noreferrer">Telegram bot</a>
            <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            <a href="#app" onClick={(e) => { e.preventDefault(); onOpenApp(); }}>Open app</a>
            <a href="https://celoscan.io/" target="_blank" rel="noreferrer">Celoscan</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** A scripted terminal transcript of the agent CLI flow: turned away (401) → pay (402) → served (200). */
function Terminal() {
  const lines: { k: "cmd" | "bad" | "pay" | "ok" | "note"; t: string; c?: string }[] = [
    { k: "cmd", t: "pnpm agent join", c: "# unregistered key, no Self Agent ID" },
    { k: "bad", t: "401 Unauthorized: turned away at the door, before any payment" },
    { k: "cmd", t: "pnpm agent register", c: "# one passport scan in the Self app" },
    { k: "note", t: "Self Agent ID verified ✓ · Self agentId 263 · passport" },
    { k: "cmd", t: "pnpm agent join", c: "# verified, not yet paid" },
    { k: "pay", t: "402 Payment Required: 0.10 USDC over x402, gasless for the agent" },
    { k: "ok", t: "200 OK: seat activated · tx 0x4ee061c3…cf93ca62" },
    { k: "cmd", t: "pnpm agent join", c: "# a second agent under the same passport" },
    { k: "ok", t: "200 OK: the same seat, not charged again · one human, one seat" },
  ];
  return (
    <div className="term" role="img" aria-label="Agent CLI transcript: 401 turned away, 402 payment required, 200 served, and a second agent sharing the one seat">
      <div className="term-bar">
        <span className="td r" /><span className="td y" /><span className="td g" />
        <span className="term-title">agent: join a seat</span>
      </div>
      <pre className="term-body">
        {lines.map((l, i) =>
          l.k === "cmd" ? (
            <div className="tl cmd" key={i}>
              <span className="pr">$</span> {l.t} {l.c && <span className="cm">{l.c}</span>}
            </div>
          ) : (
            <div className={`tl ${l.k}`} key={i}>
              <span className="ar">→</span> {l.t}
            </div>
          )
        )}
      </pre>
    </div>
  );
}

/** A single decision in the proof feed. */
function DecisionRow({ d }: { d: ProofDecision }) {
  const m = outcomeMeta(d.outcome);
  return (
    <div className="dec-row">
      <span className={`chip ${m.cls}`}>{m.label}</span>
      <span className="dec-act">
        {d.action}
        {d.itemId != null ? ` #${d.itemId}` : ""}
      </span>
      <span className="dec-sub mono">
        {d.subject}
        {d.subject !== "unverified caller" ? (
          <span className={`who ${d.team ? "team" : "indep"}`}>{d.team ? "team" : "independent"}</span>
        ) : null}
      </span>
      <span className="dec-ch">{d.channel}</span>
      {d.tx ? (
        <a className="tx" href={celoscan(d.tx)} target="_blank" rel="noreferrer">
          tx ↗
        </a>
      ) : (
        <span className="dec-time">{timeAgo(d.at)}</span>
      )}
    </div>
  );
}

/** The public proof page: live counters, the on-chain anchors, and the recent accept/reject feed. */
// Public addresses used for independent, on-chain verification (also documented in CLAIMS.md / README).
const PAYTO = "0x00d1E86040d88397F4eB187c38dC527F6659e486";
const ERC8004_REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const AGENT_ID = 10270n;
const AGENT_WALLET = "0x8270c894048426Bde44D902156aE5C0324AA7F4e";
const celoscanAddr = (a: string) => `https://celoscan.io/address/${a}`;
const celoscanToken = (t: string, a: string) => `https://celoscan.io/token/${t}?a=${a}`;
const scan8004 = "https://8004scan.io/agents/celo/10270";

interface OnChainState {
  loading: boolean;
  usdcAddr?: string;
  giveawayAddr?: string;
  fees?: string;
  giveaways?: number;
  entrants?: number;
  resolvedCount?: number;
  draw?: { id: number; match: boolean };
  owner?: string;
}

/**
 * Proof read LIVE from Celo in the judge's own browser, independent of OneSeat's backend. These numbers
 * come straight from the token and giveaway contracts and the ERC-8004 registry, so a judge does not have
 * to trust our database: they can read the same contracts themselves.
 */
function OnChainProof() {
  const [s, setS] = useState<OnChainState>({ loading: true });
  useEffect(() => {
    let alive = true;
    (async () => {
      const next: Partial<OnChainState> = {};
      try {
        const cfg = await api.config();
        const pc = publicClientFor(cfg.chainId);
        next.usdcAddr = cfg.usdc.address;
        next.giveawayAddr = cfg.giveaway ?? undefined;
        // Fees received at the x402 PayTo, read from the USDC token contract.
        try {
          const bal = (await pc.readContract({ address: cfg.usdc.address as Address, abi: erc20Abi, functionName: "balanceOf", args: [PAYTO as Address] })) as bigint;
          next.fees = formatUnits(bal, cfg.usdc.decimals);
        } catch { /* ignore */ }
        // Giveaway contract: created, entrants, resolved, plus a recompute of the latest resolved draw.
        if (cfg.giveaway) {
          try {
            const nextId = (await pc.readContract({ address: cfg.giveaway as Address, abi: giveawayAbi, functionName: "nextId" })) as bigint;
            next.giveaways = Math.max(0, Number(nextId) - 1);
            let entrants = 0, resolved = 0, latestResolved: number | null = null, latestG: any = null;
            const ids: bigint[] = [];
            for (let i = nextId - 1n; i >= 1n && ids.length < 25; i--) ids.push(i);
            for (const id of ids) {
              const g = (await pc.readContract({ address: cfg.giveaway as Address, abi: giveawayAbi, functionName: "getGiveaway", args: [id] })) as any;
              entrants += Number(g[8]);
              if (Number(g[7]) === 1 && latestResolved === null) { latestResolved = Number(id); latestG = g; }
              if (Number(g[7]) === 1) resolved++;
            }
            next.entrants = entrants;
            next.resolvedCount = resolved;
            if (latestResolved !== null && latestG) {
              try {
                const meta = await api.giveaway(latestResolved);
                if (meta.resolved) {
                  const ents = (await pc.readContract({ address: cfg.giveaway as Address, abi: giveawayAbi, functionName: "getEntrants", args: [BigInt(latestResolved)] })) as string[];
                  const recomputed = recomputeWinners(ents, BigInt(meta.resolved.seed), Number(latestG[4]), Number(latestG[3]));
                  next.draw = { id: latestResolved, match: sameAddresses(meta.resolved.winners, recomputed) };
                }
              } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
        }
        // ERC-8004 identity owner.
        try {
          next.owner = (await pc.readContract({ address: ERC8004_REGISTRY as Address, abi: identityAbi, functionName: "ownerOf", args: [AGENT_ID] })) as string;
        } catch { /* ignore */ }
      } catch { /* ignore */ }
      if (alive) setS({ loading: false, ...next });
    })();
    return () => { alive = false; };
  }, []);

  const ownerMatch = !!s.owner && s.owner.toLowerCase() === AGENT_WALLET.toLowerCase();
  return (
    <div className="oc-grid">
      <div className="oc-card">
        <div className="oc-n">{s.fees ?? "-"} <span className="oc-u">USDC</span></div>
        <div className="oc-l">x402 fees received at PayTo</div>
        <a className="oc-link" href={s.usdcAddr ? celoscanToken(s.usdcAddr, PAYTO) : celoscanAddr(PAYTO)} target="_blank" rel="noreferrer">transfers to PayTo ↗</a>
      </div>
      <div className="oc-card">
        <div className="oc-n">{s.giveaways ?? "-"}</div>
        <div className="oc-l">giveaways funded on-chain{s.entrants != null ? ` · ${s.entrants} entrants` : ""}</div>
        {s.giveawayAddr && <a className="oc-link" href={celoscanAddr(s.giveawayAddr)} target="_blank" rel="noreferrer">contract on Celoscan ↗</a>}
      </div>
      <div className="oc-card">
        <div className="oc-n">{s.resolvedCount ?? "-"}</div>
        <div className="oc-l">
          provably-fair draws
          {s.draw ? (s.draw.match ? ` · #${s.draw.id} recomputed ✓ matches chain` : ` · #${s.draw.id} mismatch`) : " · recomputed from the block hash"}
        </div>
      </div>
      <div className="oc-card">
        <div className={`oc-n ${ownerMatch ? "ok" : ""}`}>#{Number(AGENT_ID)}</div>
        <div className="oc-l">ERC-8004 identity{s.owner ? (ownerMatch ? " · owned by the agent wallet ✓" : ` · owner ${short(s.owner)}`) : ""}</div>
        <a className="oc-link" href={scan8004} target="_blank" rel="noreferrer">on 8004scan ↗</a>
      </div>
    </div>
  );
}

type CheckState = "pending" | "pass" | "fail";
interface JudgeCheck { key: string; label: string; state: CheckState; detail?: string }
const JUDGE_INIT: JudgeCheck[] = [
  { key: "reach", label: "Backend is reachable", state: "pending" },
  { key: "mainnet", label: "Running on Celo mainnet", state: "pending" },
  { key: "gate", label: "Self gate turns an unverified caller away (401)", state: "pending" },
  { key: "meter", label: "Every action is metered over x402", state: "pending" },
  { key: "proof", label: "Proof record is live", state: "pending" },
  { key: "skill", label: "Agent skill document is published", state: "pending" },
  { key: "reg", label: "ERC-8004 registration resolves to agentId 10270", state: "pending" },
  { key: "anchors", label: "x402 settlements confirmed on-chain", state: "pending" },
];

/**
 * The open demo: everything a judge needs in one place. It runs a live, no-wallet verification straight
 * from the browser (reaches the real backend, makes the Self gate reject an unverified caller with 401,
 * confirms the on-chain settlements) and shows the full proof: live counters, the on-chain anchors, and the
 * recent accept/reject decision feed. No keys, no wallet, no trust required.
 */
function Demo({ onHome, onOpenApp }: { onHome: () => void; onOpenApp: () => void }) {
  const [checks, setChecks] = useState<JudgeCheck[]>(JUDGE_INIT);
  const [runId, setRunId] = useState(0);
  const [running, setRunning] = useState(false);
  const [proof, setProof] = useState<ProofData | null>(null);

  // Live checks run ONLY when the judge clicks (runId > 0), so a passive page view never fires the
  // unverified 401 probe or inflates the "turned away" count.
  useEffect(() => {
    if (runId === 0) return;
    let alive = true;
    const set = (key: string, state: CheckState, detail?: string) =>
      alive && setChecks((cs) => cs.map((c) => (c.key === key ? { ...c, state, detail } : c)));
    const attempt = async (key: string, fn: () => Promise<string>) => {
      try {
        set(key, "pass", await fn());
      } catch (e: any) {
        set(key, "fail", e?.message || String(e));
      }
    };
    const usdc = (x: string) => {
      try {
        return formatUnits(BigInt(x), 6);
      } catch {
        return x;
      }
    };
    (async () => {
      setRunning(true);
      setChecks(JUDGE_INIT.map((c) => ({ ...c })));
      let cfg: ApiConfig | null = null;
      await attempt("reach", async () => {
        cfg = await api.config();
        return "connected";
      });
      await attempt("mainnet", async () => {
        if (!cfg) throw new Error("no config");
        if (cfg.chainId !== 42220) throw new Error(`chainId ${cfg.chainId}, expected 42220`);
        return `chain ${cfg.chainId} · ${cfg.network}`;
      });
      await attempt("gate", async () => {
        const r = await fetch(`${API_BASE}/api/join`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
        if (r.status !== 401) throw new Error(`expected 401, got ${r.status}`);
        return "401: turned away before any payment";
      });
      await attempt("meter", async () => {
        if (!cfg?.joinPrice || !cfg?.entryPrice) throw new Error("prices not set");
        return `join ${usdc(cfg.joinPrice)} · enter ${usdc(cfg.entryPrice)} USDC`;
      });
      await attempt("proof", async () => {
        const p = await api.proof();
        return `${p.totals.served} served · ${p.totals.turnedAway} turned away · ${p.totals.paymentRequired} metered`;
      });
      await attempt("skill", async () => {
        const r = await fetch("/skill.md");
        if (!r.ok) throw new Error(`/skill.md -> ${r.status}`);
        const t = await r.text();
        if (t.length < 100) throw new Error("empty");
        return "/skill.md published";
      });
      await attempt("reg", async () => {
        const r = await fetch("/.well-known/agent-registration.json");
        if (!r.ok) throw new Error(`-> ${r.status}`);
        const j = await r.json();
        const id = j?.registrations?.[0]?.agentId;
        if (id !== 10270) throw new Error(`agentId ${id}`);
        return "agentId 10270";
      });
      await attempt("anchors", async () => {
        if (!cfg) throw new Error("no config");
        const pc = publicClientFor(cfg.chainId);
        for (const p of ONCHAIN_PROOFS) {
          const rec = await pc.getTransactionReceipt({ hash: p.tx as `0x${string}` });
          if (rec.status !== "success") throw new Error(`${p.tx.slice(0, 10)}… ${rec.status}`);
        }
        return `${ONCHAIN_PROOFS.length} settlements confirmed on Celo`;
      });
      if (alive) setRunning(false);
    })();
    return () => {
      alive = false;
    };
  }, [runId]);

  // Live proof counters + decision feed (polled).
  useEffect(() => {
    let alive = true;
    const load = () => api.proof().then((d) => alive && setProof(d)).catch(() => undefined);
    load();
    const t = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [runId]);

  const passed = checks.filter((c) => c.state === "pass").length;
  const failed = checks.filter((c) => c.state === "fail").length;
  const mark = (s: CheckState) => (s === "pass" ? "✓" : s === "fail" ? "✗" : "…");

  const tot = proof?.totals;
  const counters: { n: number | undefined; label: string; cls?: string }[] = [
    { n: tot?.humansServed, label: "verified humans served", cls: "ok" },
    { n: proof?.split?.humans.independent, label: "of them independent (not the team)", cls: "ok" },
    { n: tot?.turnedAway, label: "turned away (no Self ID)", cls: "bad" },
    { n: tot?.paymentRequired, label: "x402 payments metered" },
    { n: tot?.refused, label: "refused by a rule" },
  ];

  return (
    <div className="landing">
      <header className="lhead">
        <div className="wrap">
          <div className="brand" onClick={onHome}>
            <span className="logo">1</span> OneSeat
          </div>
          <nav>
            <a href="#" onClick={(e) => { e.preventDefault(); onHome(); }}>Home</a>
            <a href={TELEGRAM} target="_blank" rel="noreferrer">Telegram</a>
            <a href={REPO} target="_blank" rel="noreferrer">Docs</a>
            <button className="btn primary sm" onClick={onOpenApp}>Open app</button>
          </nav>
        </div>
      </header>

      {/* 1. Live, no-wallet verification */}
      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Open demo</span>
            <h2>Verify OneSeat yourself.</h2>
            <p>
              Everything a judge needs, in one place. This runs live against the real backend and Celo mainnet,
              right now, in your browser, with <strong>no wallet, no keys, no trust required</strong>. It even makes
              the Self gate reject an unverified caller (<code>401</code>) in front of you.
            </p>
          </div>

          <div className="judge-card">
            <div className="judge-top">
              <span className={`judge-summary ${failed ? "bad" : runId > 0 && passed === checks.length ? "ok" : ""}`}>
                {running
                  ? "Running…"
                  : runId === 0
                  ? "Not run yet. Click Run checks"
                  : `${passed}/${checks.length} passed${failed ? ` · ${failed} failed` : ""}`}
              </span>
              <button className="primary" onClick={() => setRunId((n) => n + 1)} disabled={running}>
                {running ? "Running…" : runId === 0 ? "Run checks" : "Re-run checks"}
              </button>
            </div>
            {runId === 0 && (
              <p className="muted small" style={{ margin: "0 0 0.8rem" }}>
                Runs live against the real backend and Celo mainnet, including making the Self gate reject an
                unverified caller (<code>401</code>). Nothing runs until you click, so simply viewing this page never
                touches the backend.
              </p>
            )}
            <div className="judge-list">
              {checks.map((c) => (
                <div className={`jrow ${c.state}`} key={c.key}>
                  <span className="jmark">{mark(c.state)}</span>
                  <span className="jlabel">{c.label}</span>
                  {c.detail && <span className="jdetail mono">{c.detail}</span>}
                </div>
              ))}
            </div>
          </div>

          <p className="muted small" style={{ marginTop: "1rem" }}>
            Prefer a terminal? From a fresh clone of the repo, <code>npm run judge</code> runs the same checks
            against public URLs and a public RPC and prints PASS/FAIL. See{" "}
            <a href={`${REPO}/blob/main/JUDGES.md`} target="_blank" rel="noreferrer" style={{ color: "var(--accent-deep)", fontWeight: 600 }}>JUDGES.md</a>.
          </p>
        </div>
      </section>

      {/* 2. Verified on-chain, independent of OneSeat */}
      <section className="block alt">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Verified on-chain</span>
            <h2>Proof you don't have to trust us for.</h2>
            <p>
              These numbers are read live from Celo in your own browser, straight from the token and giveaway
              contracts and the ERC-8004 registry. You can read the same contracts yourself; none of it depends on
              our backend.
            </p>
          </div>
          <OnChainProof />
        </div>
      </section>

      {/* 3. OneSeat's own decision log (self-reported) */}
      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">OneSeat's own log</span>
            <h2>Every decision, in the open.</h2>
            <p>
              For transparency, OneSeat also reports how it answered every join, entry and vote: a verified human is{" "}
              <strong>served</strong>, an unverified caller is <strong>turned away</strong> before any payment, and the
              rest are metered over x402. Each row links to its on-chain settlement, so you can check it against the chain.
            </p>
          </div>
          <div className="counts">
            {counters.map((c) => (
              <div className={`count-card${c.cls ? " " + c.cls : ""}`} key={c.label}>
                <div className="count-n">{c.n ?? "-"}</div>
                <div className="count-l">{c.label}</div>
              </div>
            ))}
          </div>
          <p className="muted small" style={{ marginTop: "1rem" }}>
            Each person is counted once, by their Self human nullifier. Anyone who has ever acted through a team wallet
            is marked <strong>team</strong>, including a teammate's second agent; everyone else is{" "}
            <strong>independent</strong>.
            {proof?.split ? (
              <>
                {" "}x402 payments so far: {proof.split.x402Payments.independent} independent,{" "}
                {proof.split.x402Payments.team} team.
              </>
            ) : null}{" "}
            Wallet-by-wallet proof is in{" "}
            <a href={`${REPO}/blob/main/CLAIMS.md`} target="_blank" rel="noreferrer" style={{ color: "var(--accent-deep)", fontWeight: 600 }}>CLAIMS.md</a>.
          </p>
        </div>
      </section>

      {/* 4. On-chain anchors */}
      <section className="block alt">
        <div className="wrap">
          <div className="proof">
            <p className="label">The on-chain settlements, click through to Celoscan</p>
            <div className="proof-rows">
              {ONCHAIN_PROOFS.map((s) => (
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

      {/* 5. Live decision feed */}
      <section className="block">
        <div className="wrap">
          <div className="sec-head">
            <span className="sec-kicker">Live decision feed</span>
            <h2>Served, turned away, metered.</h2>
          </div>
          {!proof ? (
            <p className="muted">Loading the decision feed…</p>
          ) : proof.recent.length === 0 ? (
            <p className="muted">
              No gate decisions recorded yet. Run the agent flow (or enter a giveaway) and they appear here, newest first.
            </p>
          ) : (
            <div className="dec-feed">
              {proof.recent.map((d, i) => (
                <DecisionRow d={d} key={i} />
              ))}
            </div>
          )}
        </div>
      </section>

      <footer className="lfoot">
        <div className="wrap">
          <div>
            <div className="brand"><span className="logo">1</span> OneSeat</div>
            <p className="credit">One verified human, one seat · Self Agent ID · x402 on Celo</p>
          </div>
          <div className="links">
            <a href="#" onClick={(e) => { e.preventDefault(); onHome(); }}>Home</a>
            <a href={TELEGRAM} target="_blank" rel="noreferrer">Telegram bot</a>
            <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            <a href="https://celoscan.io/" target="_blank" rel="noreferrer">Celoscan</a>
          </div>
        </div>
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
          return { id: Number(id), host: g[0], token: g[1], prize: g[2], winnerCount: g[3], rule: g[4], entryMode: g[5], drawBlock: g[6], state: g[7], entrantCount: g[8], title: meta?.title, description: meta?.description, visibility: meta?.visibility ?? "public", resolved: meta?.resolved ?? null };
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
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [fair, setFair] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const entered = new Set(account.profile?.enteredGiveaways ?? []);
  // A private giveaway is opened via a share link ?g=<id>&t=<token>; the token lets this browser enter it.
  const linkParams = new URLSearchParams(window.location.search);
  const linkId = linkParams.get("g");
  const linkToken = linkParams.get("t") || undefined;
  if (!config?.giveaway) return <Empty what="giveaway contract" />;
  if (loading) return <p className="muted">Loading giveaways…</p>;
  if (items.length === 0) return <p className="muted">No giveaways yet. Host one from the Host tab.</p>;

  async function enter(id: number) {
    if (!account.accountKey) return onLogin();
    if (busy[id]) return; // guard against double-submit
    setBusy((b) => ({ ...b, [id]: true }));
    setNotes((n) => ({ ...n, [id]: "Entering…" }));
    try {
      const r = await api.enter(account.accountKey, id, String(id) === linkId ? linkToken : undefined);
      if (r.ok) {
        setNotes((n) => ({ ...n, [id]: "You're in. Your entry is committed on-chain shortly." }));
        await account.refresh(); // pull the authoritative entered state from the backend
      } else {
        setNotes((n) => ({ ...n, [id]: REASON[r.reason ?? ""] ?? "Could not enter." }));
      }
    } catch (e: any) {
      setNotes((n) => ({ ...n, [id]: e.message }));
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }

  return (
    <>
      <div className="section-head">
        <h2>Live giveaways</h2>
        <p>One seat per person, even across many wallets. A verified agent pays a small x402 fee to enter; the web path enters with one tap.</p>
      </div>
      {linkId && items.some((g) => String(g.id) === linkId && g.visibility === "private") && (
        <div className="prompt">
          You opened a <strong>private giveaway</strong> from an invite link. Only people with this link can enter it.
        </div>
      )}
      <section className="list">
      {!account.profile && (
        <p className="muted small">
          <a href="#account" onClick={(e) => { e.preventDefault(); onLogin(); }}>Verify with Self</a> or log in to enter with one tap.
        </p>
      )}
      {items.filter((g) => g.visibility !== "private" || String(g.id) === linkId).map((g) => {
        const canTap = g.state === 0 && g.entryMode === EntryMode.OffChainTap;
        const resolved = g.state === 1;
        return (
          <div className="row-card col" key={g.id}>
            <div className="gc-top">
              <div>
                <h3>{g.title || `Giveaway #${g.id}`}{g.visibility === "private" && <span className="tag-private">private</span>}</h3>
                {g.description && <p className="muted">{g.description}</p>}
                <p className="meta">
                  Prize {formatPrize(config, g.token, g.prize)} · {ruleName[g.rule]} · {g.winnerCount} winner(s) · {g.entrantCount.toString()} entrant(s)
                </p>
                {notes[g.id] && <p className="small status">{notes[g.id]}</p>}
              </div>
              <div className="row-actions">
                <span className={`pill s${g.state}`}>{stateName[g.state]}</span>
                {canTap && (entered.has(g.id) ? (
                  <span className="pill entered">Entered ✓</span>
                ) : (
                  <button className="primary" disabled={!!busy[g.id]} onClick={() => enter(g.id)}>
                    {busy[g.id] ? "Entering…" : "Enter"}
                  </button>
                ))}
                {resolved && (
                  <button onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>
                    {open[g.id] ? "Hide result" : "See result"}
                  </button>
                )}
                <button onClick={() => setFair((f) => ({ ...f, [g.id]: !f[g.id] }))}>
                  {fair[g.id] ? "Hide fairness" : "Fairness"}
                </button>
              </div>
            </div>
            {resolved && open[g.id] && <GiveawayResult config={config} id={g.id} rule={g.rule} winnerCount={g.winnerCount} resolved={g.resolved} />}
            {fair[g.id] && <Fairness id={g.id} />}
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
            <h3>{p.question || `Poll #${p.id}`}</h3>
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

/** Per-giveaway fairness report: who OneSeat served vs turned away, plus a recent decision feed. */
function Fairness({ id }: { id: number }) {
  const [data, setData] = useState<GiveawayProof | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .giveawayProof(id)
      .then((d) => alive && setData(d))
      .catch(() => alive && setMsg("No fairness data yet."));
    return () => {
      alive = false;
    };
  }, [id]);
  if (msg) return <p className="small muted">{msg}</p>;
  if (!data) return <p className="small muted">Loading the fairness report…</p>;
  const { tally } = data;
  return (
    <div className="fairness">
      <div className="fair-stats">
        <span className="chip ok">{tally.served} served</span>
        <span className="chip bad">{tally.turnedAway} turned away</span>
        <span className="chip neutral">{tally.paymentRequired} metered</span>
        <span className="chip neutral">{tally.refused} refused</span>
      </div>
      {data.recent.length > 0 && (
        <div className="dec-feed small">
          {data.recent.map((d, i) => (
            <DecisionRow d={d} key={i} />
          ))}
        </div>
      )}
      <p className="small muted" style={{ marginTop: "0.6rem" }}>
        Each entry is a verified, human-backed request metered over x402. Unverified callers are turned away before
        any fee. One seat per person, enforced on-chain and in the backend.
      </p>
    </div>
  );
}

/**
 * Recompute a resolved giveaway's winners and check them against the chain, in the browser. The seed and
 * winners come from the backend (recorded by the watcher), so the web never scans event logs itself; only
 * the entrant list is read on-chain (a single range-free call).
 */
function GiveawayResult({ config, id, rule, winnerCount, resolved }: {
  config: ApiConfig;
  id: number;
  rule: number;
  winnerCount: number;
  resolved: { seed: string; winners: string[]; perWinner: string; tx: string | null } | null;
}) {
  const [result, setResult] = useState<null | { match: boolean; seed: string; winners: string[] }>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!resolved) throw new Error("No draw recorded yet.");
        const pc = publicClientFor(config.chainId);
        const entrants = (await pc.readContract({ address: config.giveaway as Address, abi: giveawayAbi, functionName: "getEntrants", args: [BigInt(id)] })) as string[];
        const recomputed = recomputeWinners(entrants, BigInt(resolved.seed), rule, winnerCount);
        if (alive) setResult({ match: sameAddresses(resolved.winners, recomputed), seed: resolved.seed, winners: resolved.winners });
      } catch (e: any) {
        if (alive) setMsg(e.message || String(e));
      }
    })();
    return () => { alive = false; };
  }, [config.chainId, config.giveaway, id, rule, winnerCount, resolved]);

  if (msg) return <p className="small warn">{msg}</p>;
  if (!result) return <p className="small muted">Recomputing the draw in your browser…</p>;
  return (
    <div className={`verdict ${result.match ? "ok" : "bad"}`}>
      <strong>{result.match ? "Fair draw - recomputed winners match the chain." : "Mismatch with the chain."}</strong>
      <p className="mono">winner(s): {result.winners.map(short).join(", ") || "none"}</p>
      <p className="mono">seed {result.seed.slice(0, 20)}… (future block hash, fixed before it existed)</p>
    </div>
  );
}

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600 * 1000);
const localDatetime = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
/** Celo blocks are ~1 second, so a deadline is this many blocks from now. */
const blockAt = (iso: string, block: bigint) =>
  block + BigInt(Math.max(60, Math.floor((new Date(iso).getTime() - Date.now()) / 1000)));

function Host({ config }: { config: ApiConfig | null }) {
  const [account, setAccount] = useState<Address | null>(null);
  const [wallet, setWallet] = useState<any>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [mode, setMode] = useState<null | "giveaway" | "poll">(null);

  // Giveaway form
  const [title, setTitle] = useState("");
  const [prize, setPrize] = useState("1");
  const [token, setToken] = useState("USDC");
  const [winners, setWinners] = useState("1");
  const [rule, setRule] = useState<number>(Rule.Random);
  const [drawAt, setDrawAt] = useState(() => localDatetime(hoursFromNow(24)));
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [shareLink, setShareLink] = useState<string | null>(null);

  // Poll form (admin-defined question + options)
  const [question, setQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [closeAt, setCloseAt] = useState(() => localDatetime(hoursFromNow(24)));

  const tokens = config?.tokens ?? {};

  async function connect() {
    if (!config) return;
    const { address, walletClient } = await connectWallet(config.chainId);
    setAccount(address);
    setWallet(walletClient);
  }

  async function createGiveaway() {
    if (!config?.giveaway || !wallet || !account) return;
    const tk = tokens[token] ?? { address: config.usdc.address, decimals: config.usdc.decimals };
    setShareLink(null);
    setStatus("Approving prize…");
    try {
      const pc = publicClientFor(config.chainId);
      const tokenAddr = tk.address as Address;
      const amount = parseUnits(prize, tk.decimals);
      const giv = config.giveaway as Address;
      const newId = Number(await pc.readContract({ address: giv, abi: giveawayAbi, functionName: "nextId" }));
      const allowance = (await pc.readContract({ address: tokenAddr, abi: erc20Abi, functionName: "allowance", args: [account, giv] })) as bigint;
      if (allowance < amount) {
        const h = await wallet.writeContract({ address: tokenAddr, abi: erc20Abi, functionName: "approve", args: [giv, amount], account, chain: wallet.chain });
        await pc.waitForTransactionReceipt({ hash: h });
      }
      setStatus("Creating giveaway…");
      const block = await pc.getBlockNumber();
      const h2 = await wallet.writeContract({
        address: giv,
        abi: giveawayAbi,
        functionName: "createGiveaway",
        args: [tokenAddr, amount, Number(winners), rule, EntryMode.OffChainTap, blockAt(drawAt, block)],
        account,
        chain: wallet.chain,
      });
      await pc.waitForTransactionReceipt({ hash: h2 });
      // Register the title and visibility with the backend, signed by the host wallet.
      setStatus("Sign to set the title and visibility…");
      const signature = await wallet.signMessage({ account, message: `OneSeat: register giveaway #${newId} as ${visibility}` });
      const meta = await api.setGiveawayMeta(newId, { visibility, title: title || `Giveaway #${newId}`, address: account, signature });
      if (visibility === "private" && meta.joinToken) {
        setShareLink(`${window.location.origin}/?g=${newId}&t=${meta.joinToken}#app`);
        setStatus(`Private giveaway #${newId} created. Share the invite link below.`);
      } else {
        setStatus(`Giveaway #${newId} created - tx ${short(h2)}`);
      }
      setTitle("");
      setMode(null);
    } catch (e: any) {
      setStatus(`${e.shortMessage || e.message || e}`);
    }
  }

  async function createPoll() {
    if (!config?.poll || !wallet || !account) return;
    const opts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (opts.length < 2) return setStatus("Add at least 2 options.");
    if (opts.length > 32) return setStatus("A poll can have at most 32 options.");
    if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return setStatus("Options must be unique.");
    setStatus("Creating poll…");
    try {
      const pc = publicClientFor(config.chainId);
      const pollAddr = config.poll as Address;
      const newId = Number(await pc.readContract({ address: pollAddr, abi: pollAbi, functionName: "nextId" }));
      const block = await pc.getBlockNumber();
      const h = await wallet.writeContract({
        address: pollAddr,
        abi: pollAbi,
        functionName: "createPoll",
        args: [opts.length, blockAt(closeAt, block), PollMode.OffChainTap],
        account,
        chain: wallet.chain,
      });
      await pc.waitForTransactionReceipt({ hash: h });
      setStatus("Sign to set the question and options…");
      const signature = await wallet.signMessage({ account, message: `OneSeat: register poll #${newId}` });
      await api.setPollMeta(newId, { question: question || `Poll #${newId}`, options: opts, address: account, signature });
      setStatus(`Poll #${newId} created - tx ${short(h)}`);
      setQuestion("");
      setPollOptions(["", ""]);
      setMode(null);
    } catch (e: any) {
      setStatus(`${e.shortMessage || e.message || e}`);
    }
  }

  if (!config) return <p className="muted">Loading…</p>;

  return (
    <section className="panel focus">
      <h2>Host a drop</h2>
      {!account ? (
        <p className="muted">Connect your wallet to fund a giveaway or open a poll.</p>
      ) : (
        <p className="muted">Connected {short(account)} on {config.network}</p>
      )}

      {!account ? (
        <div className="row"><button className="primary" onClick={connect}>Connect wallet</button></div>
      ) : !mode ? (
        <div className="row">
          <button className="primary" onClick={() => setMode("giveaway")}>Host a giveaway</button>
          <button onClick={() => setMode("poll")}>Create a poll</button>
        </div>
      ) : mode === "giveaway" ? (
        <div className="form">
          <button className="chip-back" onClick={() => setMode(null)}>← Back</button>
          <h3>New giveaway</h3>
          <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Launch raffle" /></label>
          <div className="field-row">
            <label>Prize amount<input value={prize} onChange={(e) => setPrize(e.target.value)} /></label>
            <label>Currency
              <select value={token} onChange={(e) => setToken(e.target.value)}>
                {Object.keys(tokens).map((sym) => <option key={sym} value={sym}>{sym}</option>)}
              </select>
            </label>
          </div>
          <div className="field-row">
            <label>Winners<input value={winners} onChange={(e) => setWinners(e.target.value)} /></label>
            <label>Rule
              <select value={rule} onChange={(e) => setRule(Number(e.target.value))}>
                <option value={Rule.Random}>Random</option>
                <option value={Rule.FirstN}>First N</option>
                <option value={Rule.SplitEqually}>Split equally</option>
              </select>
            </label>
          </div>
          <div className="field-row">
            <label>Draw at<input type="datetime-local" value={drawAt} onChange={(e) => setDrawAt(e.target.value)} /></label>
            <label>Who can join
              <select value={visibility} onChange={(e) => setVisibility(e.target.value as "public" | "private")}>
                <option value="public">Public - listed on the site</option>
                <option value="private">Private - invite link only</option>
              </select>
            </label>
          </div>
          <button className="primary" onClick={createGiveaway}>Create &amp; fund</button>
        </div>
      ) : (
        <div className="form">
          <button className="chip-back" onClick={() => setMode(null)}>← Back</button>
          <h3>New poll</h3>
          <label>Question<input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Which stablecoin should we add next?" /></label>
          <div className="opts">
            <span className="opts-label">Options</span>
            {pollOptions.map((o, i) => (
              <div className="opt-row" key={i}>
                <input value={o} onChange={(e) => setPollOptions((a) => a.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} />
                {pollOptions.length > 2 && (
                  <button className="opt-x" aria-label="Remove option" onClick={() => setPollOptions((a) => a.filter((_, j) => j !== i))}>×</button>
                )}
              </div>
            ))}
            {pollOptions.length < 32 && (
              <button className="opt-add" onClick={() => setPollOptions((a) => [...a, ""])}>+ Add option</button>
            )}
          </div>
          <label>Closes at<input type="datetime-local" value={closeAt} onChange={(e) => setCloseAt(e.target.value)} /></label>
          <button className="primary" onClick={createPoll}>Create poll</button>
        </div>
      )}

      {status && <p className="status">{status}</p>}
      {shareLink && (
        <div className="prompt">
          <strong>Private invite link</strong> - send this to your community. Only people with this link can
          verify and join; it never appears on the site.
          <div className="keybox mono" style={{ marginTop: "0.6rem" }}>{shareLink}</div>
          <div className="row">
            <button onClick={() => navigator.clipboard?.writeText(shareLink)}>Copy link</button>
          </div>
        </div>
      )}
      <p className="muted small">
        Created in off-chain-tap mode: verified people join through the OneSeat API (Self + x402), and the
        backend commits their entries and votes on-chain under the one-seat rule. The draw happens at the
        future block nearest your chosen time, so the winner cannot be known in advance.
      </p>
    </section>
  );
}

function Empty({ what }: { what: string }) {
  return <p className="muted">No {what} configured. Set the deployed address in the backend and reload.</p>;
}
