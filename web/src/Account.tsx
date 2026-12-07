import { useEffect, useRef, useState } from "react";
import { formatUnits, isAddress } from "viem";
import { api, session, type AccountProfile, type ApiConfig } from "./api.js";
import { short } from "./wallet.js";

/** The logged-in OneSeat Account for this browser (account key in localStorage). */
export function useAccount() {
  const [accountKey, setKey] = useState<string | null>(() => session.get());
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh(key = accountKey) {
    if (!key) return setProfile(null);
    try {
      const r = await api.login(key);
      setProfile(r.account);
      setError(null);
    } catch (e: any) {
      setProfile(null);
      setError(e.message === "bad_account_key" ? "That account key was not recognised." : e.message);
      if (e.message === "bad_account_key") {
        session.clear();
        setKey(null);
      }
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountKey]);

  return {
    accountKey,
    profile,
    error,
    refresh: () => refresh(),
    setProfile,
    login: (key: string) => {
      session.set(key);
      setKey(key);
    },
    logout: () => {
      session.clear();
      setKey(null);
      setProfile(null);
    },
  };
}

export type AccountState = ReturnType<typeof useAccount>;

export function AccountView({ config, account }: { config: ApiConfig | null; account: AccountState }) {
  if (config && config.accounts === false) {
    return (
      <section className="panel focus">
        <h2>Account</h2>
        <p className="muted">Accounts are not enabled on this OneSeat server (it needs ACCOUNT_ENC_KEY).</p>
      </section>
    );
  }
  if (account.accountKey && account.profile) return <Profile config={config} account={account} />;
  if (account.accountKey && !account.error) return <p className="muted">Loading your account…</p>;
  return <SignIn account={account} />;
}

function SignIn({ account }: { account: AccountState }) {
  const [mode, setMode] = useState<"choose" | "verify" | "login">("choose");
  return (
    <section className="panel focus">
      <h2>Your OneSeat account</h2>
      <p className="muted">
        One real person, one account. Verify once with Self (one passport scan) and use the same account on any
        device and in Telegram.
      </p>
      {account.error && <p className="warn">{account.error}</p>}
      {mode === "choose" ? (
        <div className="row">
          <button className="primary" onClick={() => setMode("verify")}>Verify with Self</button>
          <button onClick={() => setMode("login")}>I already have a key</button>
        </div>
      ) : mode === "verify" ? (
        <>
          <button className="chip-back" onClick={() => setMode("choose")}>← Back</button>
          <VerifyWithSelf onReady={account.login} />
        </>
      ) : (
        <>
          <button className="chip-back" onClick={() => setMode("choose")}>← Back</button>
          <LoginWithKey onLogin={account.login} />
        </>
      )}
    </section>
  );
}

function VerifyWithSelf({ onReady }: { onReady: (key: string) => void }) {
  const [reg, setReg] = useState<{ sessionId: string; scanUrl: string; deepLink: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<{ key: string; existing: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearInterval(timer.current), []);

  async function start() {
    setStatus("Starting…");
    setNewKey(null);
    try {
      const r = await api.registerStart();
      setReg(r);
      setStatus("Scan the QR with the Self app. This page updates by itself.");
      window.clearInterval(timer.current);
      timer.current = window.setInterval(async () => {
        try {
          const s = await api.registerStatus(r.sessionId);
          if (s.status === "ready") {
            window.clearInterval(timer.current);
            setReg(null);
            setStatus(null);
            setNewKey({ key: s.accountKey, existing: s.existing });
          } else if (s.status !== "pending") {
            window.clearInterval(timer.current);
            setReg(null);
            setStatus(s.reason || "The registration ended. Start again.");
          }
        } catch {
          window.clearInterval(timer.current);
          setReg(null);
          setStatus("The registration session was lost. Start again.");
        }
      }, 4000);
    } catch (e: any) {
      setStatus(e.message === "rate_limited" ? "Too many attempts, try again in a few minutes." : "Could not reach Self right now. Try again.");
    }
  }

  async function copy(key: string) {
    await navigator.clipboard?.writeText(key).catch(() => undefined);
    setCopied(true);
  }

  if (newKey) {
    return (
      <div className="form">
        <h3>✅ {newKey.existing ? "Welcome back" : "You're verified"}</h3>
        <p className="small">
          <strong>Save this account key. It is how you log in on other devices and browsers.</strong> Keep it
          private: it is your seat. It can never move funds except to your own payout address.
        </p>
        <div className="keybox mono">{newKey.key}</div>
        <div className="row">
          <button onClick={() => copy(newKey.key)}>{copied ? "Copied" : "Copy key"}</button>
          <button className="primary" onClick={() => onReady(newKey.key)}>I saved it, continue</button>
        </div>
        <p className="small muted">Use Telegram too? Link it now and join group giveaways with one tap.</p>
        <div className="row">
          <LinkTelegramButton accountKey={newKey.key} className="" />
        </div>
      </div>
    );
  }

  return (
    <div className="form">
      <h3>Verify with Self</h3>
      <p className="small muted">Creates your OneSeat account. One passport scan in the Self app, no wallet needed.</p>
      {reg ? (
        <div className="qr">
          <img src={reg.scanUrl} alt="Scan with the Self app" width={220} height={220} />
          <a href={reg.deepLink} target="_blank" rel="noreferrer">On your phone? Open the Self app</a>
        </div>
      ) : (
        <button className="primary" onClick={start}>Verify with Self</button>
      )}
      {status && <p className="small status">{status}</p>}
    </div>
  );
}

function LoginWithKey({ onLogin }: { onLogin: (key: string) => void }) {
  const [key, setKey] = useState("");
  return (
    <div className="form">
      <h3>Log in with account key</h3>
      <p className="small muted">Already verified on another device? Paste your account key.</p>
      <input value={key} onChange={(e) => setKey(e.target.value.trim())} placeholder="account key" autoComplete="off" />
      <button className="primary" disabled={key.length < 20} onClick={() => onLogin(key)}>Log in</button>
    </div>
  );
}

/** The OneSeat Telegram bot. */
export const TELEGRAM_BOT_URL = "https://t.me/oneseatbot";

/**
 * Opens Telegram already linked to this account: the backend issues a single-use code that expires in ten
 * minutes, and the bot links the chat when it receives it. No account key is pasted into Telegram.
 */
export function LinkTelegramButton({
  accountKey,
  onOpened,
  className = "primary",
  label = "Link Telegram in one tap",
}: {
  accountKey: string;
  onOpened?: () => void;
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    setErr(null);
    setBusy(true);
    // Open the tab now, inside the click, so popup blockers allow it; point it at Telegram once we have the link.
    const tab = window.open("about:blank", "_blank");
    try {
      const { url } = await api.telegramLink(accountKey);
      if (tab) tab.location.href = url;
      else window.location.href = url;
      onOpened?.();
    } catch (e: any) {
      tab?.close();
      setErr(e?.message ?? "Could not create a Telegram link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className={className} onClick={go} disabled={busy}>
        {busy ? "Opening Telegram…" : label}
      </button>
      {err && <p className="small warn">{err}</p>}
    </>
  );
}

function Profile({ config, account }: { config: ApiConfig | null; account: AccountState }) {
  const p = account.profile!;
  const key = account.accountKey!;
  const [payout, setPayout] = useState(p.payoutAddress ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [watchTelegram, setWatchTelegram] = useState(false);

  // After opening Telegram, refresh the profile every 3s (for up to 2 minutes) until it shows as linked.
  useEffect(() => {
    if (!watchTelegram || p.telegramLinked) return;
    let n = 0;
    const t = window.setInterval(() => {
      n++;
      void account.refresh();
      if (n >= 40) window.clearInterval(t);
    }, 3000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchTelegram, p.telegramLinked]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const dec = config?.usdc.decimals ?? 6;

  async function savePayout() {
    if (saving) return;
    if (payout && !isAddress(payout)) return setMsg("That is not a valid address.");
    setSaving(true);
    setMsg(null);
    try {
      const r = await api.setPayout(key, payout || null);
      account.setProfile(r.account); // reflect the authoritative saved address, not local state
      setEditing(false);
      setMsg(payout ? "Payout address connected. Prizes are swept there automatically." : "Payout address cleared.");
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function sweep() {
    if (sweeping) return;
    setSweeping(true);
    setMsg("Sweeping…");
    try {
      const r = await api.sweep(key);
      setMsg(r.swept && r.swept.length ? `Sent ${r.swept.length} transfer(s) to your payout address.` : "Nothing to sweep right now.");
      await account.refresh();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSweeping(false);
    }
  }

  return (
    <section className="panel">
      <h2>Your OneSeat account</h2>
      <p className="mono">agent {p.agentAddress} · id {p.agentId}</p>
      {!p.payoutAddress && (
        <div className="prompt">
          <strong>Add your payout address</strong> below, so prizes can reach you. Prizes land on your OneSeat
          agent wallet and are swept to your own wallet - OneSeat sponsors the CELO gas for the transfer.
        </div>
      )}
      <div className="cards">
        <div className="card"><h3>{p.stats.entries}</h3><p>giveaway entries</p></div>
        <div className="card"><h3>{p.stats.votes}</h3><p>poll votes</p></div>
        <div className="card"><h3>{p.stats.wins}</h3><p>prizes won</p></div>
      </div>

      <div className="forms">
        <div className="form">
          <h3>Payout address</h3>
          <p className="small muted">
            Your own wallet. Prizes land on your OneSeat agent wallet and are swept here right away; OneSeat never
            holds your funds.
          </p>
          {p.payoutAddress && !editing ? (
            <>
              <div className="connected"><span className="dot" /> Connected <span className="mono">{short(p.payoutAddress)}</span></div>
              <div className="row">
                <button onClick={() => { setPayout(p.payoutAddress ?? ""); setEditing(true); }}>Change address</button>
                <button className="primary" onClick={sweep} disabled={sweeping}>{sweeping ? "Sweeping…" : "Sweep now"}</button>
              </div>
            </>
          ) : (
            <>
              <input value={payout} onChange={(e) => setPayout(e.target.value.trim())} placeholder="0x…" />
              <div className="row">
                <button className="primary" onClick={savePayout} disabled={saving || (!!payout && !isAddress(payout))}>
                  {saving ? "Saving…" : "Connect payout address"}
                </button>
                {p.payoutAddress && <button onClick={() => { setEditing(false); setPayout(p.payoutAddress ?? ""); }}>Cancel</button>}
              </div>
            </>
          )}
          {p.stats.heldWinnings.length > 0 && (
            <p className="small warn">
              Waiting to be swept:{" "}
              {p.stats.heldWinnings.map((w) => `${formatUnits(BigInt(w.amount), dec)} (giveaway #${w.giveawayId})`).join(", ")}
              {!p.payoutAddress && " - set a payout address to receive it."}
            </p>
          )}
        </div>

        <div className="form">
          <h3>Telegram</h3>
          {p.telegramLinked ? (
            <>
              <p className="small muted">
                Linked. Tap Enter on any group giveaway or vote in any poll in Telegram, with no extra step.
              </p>
              <div className="row">
                <a className="btn" href={TELEGRAM_BOT_URL} target="_blank" rel="noreferrer">Open the OneSeat bot</a>
              </div>
            </>
          ) : (
            <>
              <p className="small muted">
                Link your seat to Telegram to join group giveaways and polls with one tap. This opens the OneSeat
                bot already linked to your account. Just press Start.
              </p>
              <div className="row">
                <LinkTelegramButton accountKey={key} onOpened={() => setWatchTelegram(true)} />
              </div>
              {watchTelegram && <p className="small muted">Press Start in Telegram. This page updates once it is linked.</p>}
              <p className="small muted">
                Prefer to do it by hand? Message the bot <code>/link</code> followed by your account key.
              </p>
            </>
          )}
          <button onClick={() => setShowKey((s) => !s)}>{showKey ? "Hide account key" : "Show account key"}</button>
          {showKey && <div className="keybox mono">{key}</div>}
          <button onClick={account.logout}>Log out of this browser</button>
        </div>
      </div>
      {msg && <p className="status">{msg}</p>}
      <p className="muted small">
        Trust model: OneSeat keeps your Self identity key encrypted so your account works on any device. That is custody
        of your identity, not your money: prizes are swept to your payout address. Agent {short(p.agentAddress)}.
      </p>
    </section>
  );
}
