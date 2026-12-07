import { Bot, InlineKeyboard, type Context } from "grammy";
import { formatUnits } from "viem";
import { config } from "./config.js";
import * as service from "./service.js";
import * as db from "./db.js";
import * as chain from "./chain.js";
import { accountForTelegram, accountsEnabled, linkTelegramAccount, linkTelegramWithCode, looksLikeAccountKey, type Account } from "./accounts.js";
import type { Notifier } from "./events.js";
import { durationToBlocks, esc, kv, parseDuration, parsePollArgs, parseRule, reasonText, short } from "./bot-helpers.js";

/**
 * Groupable Telegram bot for OneSeat.
 *
 * People verify once on the web (one Self passport scan creates their OneSeat Account), then link
 * Telegram with `/link <account key>`. Group admins host giveaways (funded from their own wallet) and
 * polls; members join with one tap. Every tap is keyed by the account's human nullifier, so one real
 * person counts once no matter how many Telegram accounts or wallets they have.
 *
 * The bot is optional: without TELEGRAM_BOT_TOKEN it is disabled and the rest of the backend runs.
 */

const RULE_LABEL = ["first N", "random", "split equally"];
const STATE_LABEL = ["open", "resolved", "cancelled"];

const COMMAND_MENU = [
  { command: "start", description: "What OneSeat is and how to begin" },
  { command: "verify", description: "Verify with Self on the web (DM me)" },
  { command: "link", description: "Link this Telegram to your OneSeat account" },
  { command: "mystatus", description: "Check your link status" },
  { command: "mykey", description: "Where to find your account key" },
  { command: "giveaway", description: "Admins: host a giveaway funded from your wallet" },
  { command: "poll", description: "Admins: start a one-person-one-vote poll" },
  { command: "stats", description: "OneSeat stats" },
  { command: "help", description: "How it works" },
];

const verifyUrl = () => `${config.webUrl.replace(/\/$/, "")}/#account`;
// Telegram only accepts public http(s) URLs in buttons (not localhost); fall back to a text link.
const canButton = (url: string) => /^https:\/\//.test(url) && !/localhost|127\.0\.0\.1/.test(url);
const explorer = () => config.chain.blockExplorers?.default.url ?? "";
const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

async function amountLabel(amount: bigint, token: string): Promise<string> {
  const isUsdc = token.toLowerCase() === config.usdc.address.toLowerCase();
  const dec = await chain.tokenDecimals(token).catch(() => (isUsdc ? config.usdc.decimals : 18));
  return `${formatUnits(amount, dec)} ${isUsdc ? config.usdc.name : "tokens"}`;
}

function verifyText(): string {
  return (
    "🔐 <b>Verify with Self</b>\n\n" +
    `1. Open ${esc(verifyUrl())} and tap <b>Verify with Self</b>.\n` +
    "2. Scan the QR with the Self app (one passport scan, proves you are a unique real person).\n" +
    "3. Copy the <b>account key</b> the page shows you and send it to me here:\n" +
    "<code>/link &lt;account key&gt;</code>\n\n" +
    "Your account key logs you in on any device. Keep it private: it is your seat (entries and votes), it can never move funds except to your own payout address."
  );
}

export function createBot(): { bot: Bot; notifier: Notifier } | undefined {
  if (!config.telegramBotToken) {
    console.warn("[bot] disabled: set TELEGRAM_BOT_TOKEN to enable the Telegram bot");
    return undefined;
  }
  const bot = new Bot(config.telegramBotToken);

  const linked = (tgId?: number): Account | undefined => (tgId && accountsEnabled() ? accountForTelegram(tgId) : undefined);

  async function isGroupAdmin(ctx: Context): Promise<boolean> {
    if (!ctx.chat || !ctx.from) return false;
    try {
      const m = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
      return m.status === "administrator" || m.status === "creator";
    } catch {
      return false;
    }
  }

  // ---- onboarding --------------------------------------------------------------------------------

  bot.command("start", async (ctx) => {
    // One-tap linking from the web app: t.me/<bot>?start=link_<code> arrives here as "/start link_<code>".
    const payload = (ctx.match?.toString() ?? "").trim();
    if (payload.startsWith("link_") && ctx.chat?.type === "private") {
      if (!accountsEnabled()) return void ctx.reply("Accounts are not enabled on this OneSeat server yet.");
      const a = linkTelegramWithCode(ctx.from!.id, payload.slice(5));
      if (!a) {
        return void ctx.reply(
          "That link has expired or was already used. Open your profile on the web app and tap Link Telegram again.",
        );
      }
      return void ctx.reply(
        `Linked. This Telegram now uses your OneSeat seat (agent <code>${esc(a.agentAddress)}</code>).\n\n` +
          "You can now tap <b>Enter</b> on any group giveaway or vote in any poll, with no extra step.\n\n" +
          (a.payoutAddress
            ? `Prizes go to your payout address <code>${esc(a.payoutAddress)}</code>.`
            : "Set a payout address on the web app so any prize you win is sent to your own wallet."),
        { parse_mode: "HTML" },
      );
    }
    const a = ctx.chat?.type === "private" ? linked(ctx.from?.id) : undefined;
    const url = verifyUrl();
    const web = config.webUrl;
    const kb = new InlineKeyboard();
    if (canButton(web)) kb.url("Open the app", web).row();
    if (!a && canButton(url)) kb.url("Verify with Self", url).row();
    kb.text("How it works", "how_link");
    const intro = a
      ? `🪑 <b>Welcome back to OneSeat.</b>\nYou're linked to agent <code>${esc(a.agentAddress)}</code>. Tap <b>Enter</b> on any group giveaway, vote in a poll, or open the app.\n\n`
      : "🪑 <b>OneSeat</b> - one verified human, one seat.\n\n" +
        "Fair giveaways and polls on Celo where each real person counts once, proven by <b>Self Agent ID</b>. Prizes are locked on-chain and winners are drawn provably-fair.\n\n";
    await ctx.reply(
      intro +
        "<b>Join in three steps</b>\n" +
        `1. Verify once on the web with Self - one passport scan, no wallet: ${esc(url)}\n` +
        "2. On your profile in the web app, tap <b>Link Telegram</b>. It opens this chat already linked. (Or DM me <code>/link &lt;account key&gt;</code>.)\n" +
        "3. Tap <b>Enter</b> on any giveaway, or vote in any poll.\n\n" +
        "<b>Finding giveaways.</b> Public ones appear here in your groups and on the web app. Private ones open only from an <b>invite link</b> the host shares with their community - no link, no entry.\n\n" +
        "<b>Hosting (group admins).</b> Add me to your group as an admin, then <code>/giveaway</code> or <code>/poll</code>. Choose public (also listed on the web) or private (invite-link only, members at creation).\n\n" +
        "Commands: /verify · /link · /giveaway · /poll · /mystatus · /stats · /help",
      { parse_mode: "HTML", reply_markup: kb }
    );
  });

  bot.callbackQuery("how_link", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(verifyText(), { parse_mode: "HTML" });
  });

  bot.command("help", (ctx) =>
    ctx.reply(
      "<b>Take part</b>: verify once on the web with Self, then tap <b>Link Telegram</b> on your profile (or DM me <code>/link &lt;account key&gt;</code>). Tap Enter or a poll option in any group.\n\n" +
        "<b>Host (group admins)</b>:\n" +
        "<code>/giveaway amount=0.5 winners=1 rule=random duration=60m</code> - I DM you the transactions to fund it from your own wallet; once funded I post it here.\n" +
        "<code>/poll Question? | Option A | Option B | dur=1h</code>\n\n" +
        "<b>Status</b>: /giveaway &lt;id&gt;, /poll &lt;id&gt;, /stats, /mystatus\n\n" +
        "Prizes go to your OneSeat agent wallet and are swept straight to your own payout address (set it on the web).",
      { parse_mode: "HTML" }
    )
  );

  bot.command("verify", async (ctx) => {
    if (ctx.chat?.type !== "private") return void ctx.reply("DM me /verify so your account key stays private.");
    const a = linked(ctx.from?.id);
    if (a) return void ctx.reply(`✅ Already linked to agent <code>${a.agentAddress}</code>.`, { parse_mode: "HTML" });
    const url = verifyUrl();
    await ctx.reply(verifyText(), {
      parse_mode: "HTML",
      reply_markup: canButton(url) ? new InlineKeyboard().url("Verify with Self", url) : undefined,
    });
  });

  bot.command("link", async (ctx) => {
    if (ctx.chat?.type !== "private") {
      // Never leave an account key sitting in a group.
      await ctx.deleteMessage().catch(() => undefined);
      return void ctx.reply("Please DM me /link - never paste your account key in a group.");
    }
    if (!accountsEnabled()) return void ctx.reply("Accounts are not enabled on this OneSeat server yet.");
    const key = (ctx.match?.toString() ?? "").trim();
    if (!key) return void ctx.reply("Send your account key: <code>/link &lt;account key&gt;</code>", { parse_mode: "HTML" });
    if (!looksLikeAccountKey(key)) return void ctx.reply("That does not look like a OneSeat account key. Copy it again from the web page.");
    const a = linkTelegramAccount(ctx.from!.id, key);
    if (!a) return void ctx.reply("That account key was not found. Verify on the web first: /verify");
    await ctx.deleteMessage().catch(() => undefined); // remove the key from the chat history
    await ctx.reply(
      `✅ Linked. This Telegram now uses your OneSeat account (agent <code>${a.agentAddress}</code>).\n\n` +
        (a.payoutAddress
          ? `Payout address: <code>${a.payoutAddress}</code>`
          : "Set a payout address on the web so any prize you win is swept to your own wallet."),
      { parse_mode: "HTML" }
    );
  });

  bot.command("mystatus", async (ctx) => {
    const a = linked(ctx.from?.id);
    if (!a) return void ctx.reply("Not linked yet. Verify on the web, then DM me /link <account key>. See /verify.");
    const p = db.participationOf(a.nullifier);
    const held = db.heldWinnings(a.nullifier).length;
    await ctx.reply(
      "✅ <b>Linked</b>\n" +
        `Agent: <code>${a.agentAddress}</code> (id ${esc(a.agentId)})\n` +
        `Payout: ${a.payoutAddress ? `<code>${a.payoutAddress}</code>` : "<i>not set - set it on the web</i>"}\n` +
        `Entries: ${p.entries} · votes: ${p.votes}${held ? ` · prizes waiting: ${held}` : ""}`,
      { parse_mode: "HTML" }
    );
  });

  bot.command("mykey", (ctx) =>
    ctx.reply(
      "🔑 Your account key lives on the web, not in Telegram: it was shown when you verified and is saved in your browser " +
        `(Account tab at ${verifyUrl()}). Lost it? Verify with Self again on the web and you get the same account and key back.`
    )
  );

  bot.command("stats", (ctx) => {
    const s = service.stats();
    return ctx.reply(`OneSeat (${s.network}) - accounts: ${s.accounts} · seats activated: ${s.seats}`);
  });

  // ---- giveaways -----------------------------------------------------------------------------

  async function giveawayStatus(ctx: Context, id: number) {
    try {
      const g = await service.giveawayView(id);
      await ctx.reply(
        `🎁 Giveaway #${g.id}${g.title ? ` - ${g.title}` : ""}\n` +
          `Prize: ${await amountLabel(BigInt(g.prize), g.token)}\n` +
          `Rule: ${RULE_LABEL[g.rule] ?? g.rule}, winners: ${g.winnerCount}\n` +
          `Entrants: ${g.entrantCount} · State: ${STATE_LABEL[g.state] ?? g.state}\n` +
          `Draw block: ${g.drawBlock}`
      );
    } catch {
      await ctx.reply(`No giveaway #${id} found on ${config.network}.`);
    }
  }

  // /giveaway <id>  (status)  |  /giveaway amount=0.5 winners=1 rule=random duration=60m [title=...]
  bot.command("giveaway", async (ctx) => {
    const arg = (ctx.match ?? "").toString().trim();
    if (/^\d+$/.test(arg)) return giveawayStatus(ctx, Number(arg));
    const usage = "Usage: /giveaway amount=0.5 winners=1 rule=random duration=60m";
    if (!isGroup(ctx)) return void ctx.reply("Run /giveaway inside your group so I know where to post it. " + usage);
    if (!(await isGroupAdmin(ctx))) return void ctx.reply("Only a group admin can host a giveaway.");
    const host = linked(ctx.from?.id);
    if (!host) return void ctx.reply("Link your verified OneSeat account first: DM me /verify.");
    const human = await chain.humanOf(host.agentAddress).catch(() => ({ ok: false, nullifier: 0n }));
    if (!human.ok) return void ctx.reply("Your Self agent is not verified (or its proof expired). Verify again on the web.");

    const a = kv(arg);
    if (!a.amount) return void ctx.reply(usage);
    const rule = parseRule(a.rule ?? "random");
    if (rule === null) return void ctx.reply("rule must be first / random / split.");
    const seconds = parseDuration(a.duration ?? "60m");
    if (seconds === null) return void ctx.reply("duration like 30m, 2h, 1d.");
    const winners = a.winners ? Number(a.winners) : 1;
    const chatTitle = (ctx.chat as { title?: string }).title;
    const title = a.title ? a.title.replace(/_/g, " ") : chatTitle ? `${chatTitle} giveaway` : "Telegram giveaway";
    // Default private for a group: it stays in this group and only current members (at creation) can join.
    // Pass visibility=public to also list it on the website.
    const visibility = a.visibility === "public" ? "public" : "private";

    const prep = await service.prepareHostGiveaway({
      chatId: String(ctx.chat!.id),
      hostTg: String(ctx.from!.id),
      nullifier: host.nullifier,
      amount: a.amount,
      winners,
      rule,
      durationBlocks: durationToBlocks(seconds, config.blockTimeSeconds),
      title,
      visibility,
    }).catch((e) => ({ error: (e as { shortMessage?: string })?.shortMessage ?? "Could not reach the chain, try again." }));
    if ("error" in prep) return void ctx.reply("⚠️ " + prep.error);

    const [approve, create] = prep.txs;
    const msg =
      "🧾 <b>Fund and lock your giveaway</b>\n\n" +
      `Prize: <b>${esc(await amountLabel(prep.prize, config.usdc.address))}</b> · winners: <b>${winners}</b> · rule: <b>${RULE_LABEL[rule]}</b>\n` +
      `Draws at block <b>${prep.drawBlock}</b> (about ${Math.round(seconds / 60)} min from now) on ${esc(config.network)} (chainId ${config.chainId}).\n\n` +
      "Send these two transactions from <b>your own wallet</b>, in order. The prize is locked in the contract: nobody, including OneSeat, can withdraw it early; it goes only to verified winners or back to you.\n\n" +
      `<b>1. Approve ${esc(config.usdc.name)}</b>\n• To: <code>${approve.to}</code>\n• Value: <code>0</code>\n• Data: <code>${approve.data}</code>\n\n` +
      `<b>2. Create the giveaway</b>\n• To: <code>${create.to}</code>\n• Value: <code>0</code>\n• Data: <code>${create.data}</code>\n\n` +
      "Fund it before the draw block. The moment it is on-chain I post it in the group with a one-tap <b>Enter</b> button.";
    try {
      await ctx.api.sendMessage(ctx.from!.id, msg, { parse_mode: "HTML" });
      await ctx.reply("📩 I've DM'd you the funding transactions. Fund it and I'll post the giveaway here.");
    } catch {
      await ctx.reply("I could not DM you. Start a chat with me first (tap my name, then Start), then run /giveaway again.");
    }
  });

  // ---- polls ---------------------------------------------------------------------------------

  async function pollStatus(ctx: Context, id: number) {
    try {
      const p = await service.pollView(id);
      const lines = (p.options ?? p.tally.map((_, i) => `Option ${i}`)).map((label, i) => `  ${label}: ${p.tally[i] ?? 0}`);
      await ctx.reply(
        `🗳️ Poll #${p.id}${p.question ? ` - ${p.question}` : ""}\n` +
          `${p.closed ? "closed" : "open"} · votes: ${p.totalVotes}\n` +
          lines.join("\n")
      );
    } catch {
      await ctx.reply(`No poll #${id} found on ${config.network}.`);
    }
  }

  async function postPoll(chatId: string | number, id: number, question: string, options: string[]) {
    const kb = new InlineKeyboard();
    options.forEach((o, i) => kb.text(o.slice(0, 60), `pv:${id}:${i}`).row());
    await bot.api.sendMessage(
      chatId,
      "🗳️ <b>Poll is live!</b>\n\n" +
        `<b>${esc(question)}</b>\n\n` +
        "One verified person, one vote. Tap to vote 👇\n" +
        (config.pollAddress ? `<i>Tally is public on-chain: ${explorer()}/address/${config.pollAddress}</i>` : ""),
      { parse_mode: "HTML", reply_markup: kb }
    );
  }

  async function postGiveaway(chatId: string | number, id: number, title: string, prize: bigint, token: string, winners: number, rule: number) {
    const kb = new InlineKeyboard().text("🎟️ Enter", `enter:${id}`);
    await bot.api.sendMessage(
      chatId,
      "🎉 <b>Giveaway is LIVE!</b>\n\n" +
        `<b>${esc(title || `Giveaway #${id}`)}</b>\n` +
        `Prize: <b>${esc(await amountLabel(prize, token))}</b> · winners: <b>${winners}</b> · ${RULE_LABEL[rule] ?? ""}\n\n` +
        "One verified person, one seat. Tap to enter 👇\n" +
        (config.giveawayAddress ? `<i>Locked on-chain: ${explorer()}/address/${config.giveawayAddress}</i>` : ""),
      { parse_mode: "HTML", reply_markup: kb }
    );
  }

  // /poll <id>  (status)  |  /poll Question? | Opt A | Opt B [| dur=1h]
  bot.command("poll", async (ctx) => {
    const arg = (ctx.match ?? "").toString().trim();
    if (/^\d+$/.test(arg)) return pollStatus(ctx, Number(arg));
    const usage = "Usage: /poll Your question? | Option A | Option B [| dur=1h]";
    if (!isGroup(ctx)) return void ctx.reply("Run /poll inside your group so I know where to post it. " + usage);
    if (!(await isGroupAdmin(ctx))) return void ctx.reply("Only a group admin can start a poll.");
    if (!linked(ctx.from?.id)) return void ctx.reply("Link your verified OneSeat account first: DM me /verify.");
    if (!config.pollAddress || !config.operatorPrivateKey) return void ctx.reply("Polls are not configured on this server.");
    const parsed = parsePollArgs(arg);
    if ("error" in parsed) return void ctx.reply(parsed.error === "usage" ? usage : parsed.error);
    try {
      // Polls hold no funds, so the operator opens them on-chain (gas only, attribution-tagged).
      const r = await service.hostPoll({
        question: parsed.question,
        options: parsed.options,
        closeIn: Number(durationToBlocks(parsed.durationSeconds, config.blockTimeSeconds)),
      });
      db.setChatFor("poll", r.id, String(ctx.chat!.id));
      await postPoll(ctx.chat!.id, r.id, parsed.question, parsed.options);
    } catch (e: any) {
      await ctx.reply(`Could not create the poll: ${e.shortMessage || e.message || e}`);
    }
  });

  // ---- one-tap participation -----------------------------------------------------------------

  async function memberOk(ctx: Context): Promise<boolean> {
    if (!ctx.chat || ctx.chat.type === "private" || !ctx.from) return true;
    try {
      const m = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
      return ["member", "administrator", "creator"].includes(m.status) || (m.status === "restricted" && m.is_member);
    } catch {
      return false;
    }
  }

  bot.callbackQuery(/^enter:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match![1]);
    const a = linked(ctx.from.id);
    if (!a) return void ctx.answerCallbackQuery({ text: reasonText("not_linked", "enter"), show_alert: true });
    if (!(await memberOk(ctx))) return void ctx.answerCallbackQuery({ text: reasonText("not_member", "enter"), show_alert: true });
    // Private giveaways are group-only and member-at-creation only (the membership snapshot).
    const meta = db.getGiveawayMeta(id);
    let joinToken: string | undefined;
    if (meta?.visibility === "private") {
      const chatId = ctx.chat ? String(ctx.chat.id) : "";
      if (meta.tgChatId && meta.tgChatId !== chatId) {
        return void ctx.answerCallbackQuery({ text: "This giveaway is private to another group.", show_alert: true });
      }
      const joined = db.tgJoinedAt(chatId, String(ctx.from.id));
      if (joined && joined > meta.createdAt) {
        return void ctx.answerCallbackQuery({ text: "Members only: you joined the group after this giveaway started.", show_alert: true });
      }
      joinToken = meta.joinToken ?? undefined;
    }
    const r = await service
      .enterGiveaway(id, service.actingFromAccount(a), { requireSeat: false, joinToken })
      .catch((): service.Result => ({ ok: false, reason: "error" }));
    await ctx.answerCallbackQuery({
      text: r.ok ? "✅ You're in! Good luck." : reasonText(r.reason, "enter"),
      show_alert: true,
    });
  });

  // Membership snapshot: record when a user joins a group, so private giveaways can keep out newcomers.
  bot.on("chat_member", (ctx) => {
    const u = ctx.chatMember;
    const joined = ["member", "administrator", "creator"].includes(u.new_chat_member.status);
    const wasOut = ["left", "kicked"].includes(u.old_chat_member.status);
    if (joined && wasOut) db.recordTgJoin(String(ctx.chat.id), String(u.new_chat_member.user.id));
  });

  bot.callbackQuery(/^pv:(\d+):(\d+)$/, async (ctx) => {
    const id = Number(ctx.match![1]);
    const option = Number(ctx.match![2]);
    const a = linked(ctx.from.id);
    if (!a) return void ctx.answerCallbackQuery({ text: reasonText("not_linked", "vote"), show_alert: true });
    if (!(await memberOk(ctx))) return void ctx.answerCallbackQuery({ text: reasonText("not_member", "vote"), show_alert: true });
    const r = await service
      .voteInPoll(id, service.actingFromAccount(a), option, { requireSeat: false })
      .catch((): service.Result => ({ ok: false, reason: "error" }));
    await ctx.answerCallbackQuery({ text: r.ok ? "✅ Vote counted. Thanks!" : reasonText(r.reason, "vote"), show_alert: true });
  });

  // ---- operator-funded hosting (ADMIN_TELEGRAM_IDS) ------------------------------------------

  const isOperatorAdmin = (id?: number) => !!id && config.adminTelegramIds.includes(String(id));

  // /newgiveaway <prizeUSDC> <winners> <random|first|split> <drawInBlocks> [title...]
  bot.command("newgiveaway", async (ctx) => {
    if (!isOperatorAdmin(ctx.from?.id)) return ctx.reply("Only an admin can create giveaways here.");
    const parts = (ctx.match || "").trim().split(/\s+/);
    if (parts.length < 4) return ctx.reply("Usage: /newgiveaway <prizeUSDC> <winners> <random|first|split> <drawInBlocks> [title]");
    const [prize, winners, rule, drawIn, ...titleParts] = parts;
    try {
      const title = titleParts.join(" ") || "Giveaway via Telegram";
      const r = await service.hostGiveaway({ prize, winners: Number(winners), rule, drawIn: Number(drawIn), title });
      await ctx.reply(`Giveaway #${r.id} created and funded. tx ${r.tx}`);
      if (isGroup(ctx)) {
        db.setChatFor("giveaway", r.id, String(ctx.chat!.id));
        const g = await service.giveawayView(r.id);
        await postGiveaway(ctx.chat!.id, r.id, title, BigInt(g.prize), g.token, g.winnerCount, g.rule);
      }
    } catch (e: any) {
      await ctx.reply(`Could not create giveaway: ${e.shortMessage || e.message || e}`);
    }
  });

  // /newpoll <closeInBlocks> | question | option1 | option2 | ...
  bot.command("newpoll", async (ctx) => {
    if (!isOperatorAdmin(ctx.from?.id)) return ctx.reply("Only an admin can create polls here.");
    const segs = (ctx.match || "").split("|").map((s) => s.trim());
    const closeIn = Number(segs[0]);
    const question = segs[1];
    const options = segs.slice(2).filter(Boolean);
    if (!Number.isInteger(closeIn) || !question || options.length < 2)
      return ctx.reply("Usage: /newpoll <closeInBlocks> | question | option1 | option2 | ...");
    try {
      const r = await service.hostPoll({ options, closeIn, question });
      await ctx.reply(`Poll #${r.id} created. tx ${r.tx}`);
      if (isGroup(ctx)) {
        db.setChatFor("poll", r.id, String(ctx.chat!.id));
        await postPoll(ctx.chat!.id, r.id, question, options);
      }
    } catch (e: any) {
      await ctx.reply(`Could not create poll: ${e.shortMessage || e.message || e}`);
    }
  });

  // ---- notifier (used by the watcher) --------------------------------------------------------

  async function dmAccount(nullifier: string, html: string) {
    for (const tg of db.telegramIdsFor(nullifier)) {
      await bot.api.sendMessage(tg, html, { parse_mode: "HTML" }).catch(() => undefined); // user may not have started the bot
    }
  }

  const notifier: Notifier = {
    async onGiveawayLive(g) {
      await postGiveaway(g.chatId, g.id, g.title, g.prize, g.token, g.winnerCount, g.rule);
    },
    async onResolved(info) {
      if (!info.chatId) return; // web-only giveaway: shown on the site
      const each = await amountLabel(info.perWinner, info.token);
      const lines = info.winners.map((w) => `• <code>${short(w)}</code>`).join("\n");
      await bot.api.sendMessage(
        info.chatId,
        `🏆 <b>Giveaway #${info.id} resolved!</b>\n\n` +
          (info.winners.length ? `Winners (${esc(each)} each):\n${lines}\n\n` : "No entrants - the prize went back to the host.\n\n") +
          `Provably fair - seed from a future block hash: <code>${info.seed.slice(0, 18)}...</code>\n` +
          `Recompute it yourself on the web (verify a draw), or check the tx: ${explorer()}/tx/${info.txHash}`,
        { parse_mode: "HTML" }
      );
    },
    async onWon(w) {
      const amt = esc(await amountLabel(w.amount, w.token));
      await dmAccount(
        w.nullifier,
        `🎉 <b>You won ${amt}</b> in giveaway #${w.giveawayId}!\n\n` +
          (w.payoutAddress
            ? `It is being swept to your payout address <code>${w.payoutAddress}</code>.`
            : `Set a payout address on the web (${esc(verifyUrl())}) and I will sweep it to your own wallet.`)
      );
    },
    async onPayoutNeeded(w) {
      const amt = esc(await amountLabel(w.amount, w.token));
      await dmAccount(
        w.nullifier,
        `💰 Your prize of <b>${amt}</b> (giveaway #${w.giveawayId}) is waiting.\n` +
          `Set your payout address at ${esc(verifyUrl())} (Account tab) and it is swept to you automatically.`
      );
    },
    async onSwept(s) {
      const lines = await Promise.all(s.swept.map(async (t) => `• ${esc(await amountLabel(BigInt(t.amount), t.token))} - ${explorer()}/tx/${t.tx}`));
      await dmAccount(s.nullifier, `✅ Prize sent to your wallet <code>${s.payoutAddress}</code>\n${lines.join("\n")}`);
    },
  };

  bot.api.setMyCommands(COMMAND_MENU).catch((e) => console.error("[bot] setMyCommands failed:", e?.message ?? e));
  bot.catch((err) => console.error("[bot] error:", err.message));
  return { bot, notifier };
}
