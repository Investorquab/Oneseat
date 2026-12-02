import { Bot } from "grammy";
import { config } from "./config.js";
import * as service from "./service.js";

/**
 * Telegram surface for OneSeat.
 *
 * Participant join/enter/vote require a Self Agent ID *signature*, which the agent/web client produces
 * (the agent holds the key) - so verification lives there. The bot is the host/announce/monitor surface:
 * it shows live stats, giveaway and poll status, and points people to the verified web flow.
 */
export function createBot(): Bot | undefined {
  if (!config.telegramBotToken) {
    console.warn("[bot] disabled: set TELEGRAM_BOT_TOKEN to enable the Telegram bot");
    return undefined;
  }
  const bot = new Bot(config.telegramBotToken);

  bot.command("start", (ctx) =>
    ctx.reply(
      "👤🪑 *OneSeat* - one verified person, one seat.\n\n" +
        "Fair giveaways and polls on Celo where each real person counts once, proven by Self Agent ID.\n\n" +
        `Join and take part at ${config.publicUrl}\n\n` +
        "Commands: /giveaway <id>, /poll <id>, /stats, /help",
      { parse_mode: "Markdown" }
    )
  );

  bot.command("help", (ctx) =>
    ctx.reply(
      "To take part you need a Self Agent ID (one passport scan) and a seat.\n" +
        `1. Open ${config.publicUrl} and Join (one-time x402 activation).\n` +
        "2. Enter a giveaway or vote in a poll - one per real person.\n\n" +
        "Hosts: create a giveaway or poll from the web with your own wallet.\n" +
        "Status: /giveaway <id>, /poll <id>, /stats"
    )
  );

  bot.command("stats", (ctx) => {
    const s = service.stats();
    return ctx.reply(`OneSeat (${s.network}) - seats activated: ${s.seats}`);
  });

  bot.command("giveaway", async (ctx) => {
    const id = Number((ctx.match || "").trim());
    if (!Number.isInteger(id) || id <= 0) return ctx.reply("Usage: /giveaway <id>");
    try {
      const g = await service.giveawayView(id);
      const rules = ["first N", "random", "split equally"];
      const states = ["open", "resolved", "cancelled"];
      await ctx.reply(
        `🎁 Giveaway #${g.id}${g.title ? ` - ${g.title}` : ""}\n` +
          `Prize: ${g.prize} (token ${g.token})\n` +
          `Rule: ${rules[g.rule] ?? g.rule}, winners: ${g.winnerCount}\n` +
          `Entrants: ${g.entrantCount} · State: ${states[g.state] ?? g.state}\n` +
          `Draw block: ${g.drawBlock}`
      );
    } catch {
      await ctx.reply(`No giveaway #${id} found on ${config.network}.`);
    }
  });

  bot.command("poll", async (ctx) => {
    const id = Number((ctx.match || "").trim());
    if (!Number.isInteger(id) || id <= 0) return ctx.reply("Usage: /poll <id>");
    try {
      const p = await service.pollView(id);
      const lines = (p.options ?? p.tally.map((_, i) => `Option ${i}`)).map(
        (label, i) => `  ${label}: ${p.tally[i] ?? 0}`
      );
      await ctx.reply(
        `🗳️ Poll #${p.id}${p.question ? ` - ${p.question}` : ""}\n` +
          `${p.closed ? "closed" : "open"} · votes: ${p.totalVotes}\n` +
          lines.join("\n")
      );
    } catch {
      await ctx.reply(`No poll #${id} found on ${config.network}.`);
    }
  });

  const isAdmin = (id?: number) => !!id && config.adminTelegramIds.includes(String(id));

  // /newgiveaway <prizeUSDC> <winners> <random|first|split> <drawInBlocks> [title...]
  bot.command("newgiveaway", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return ctx.reply("Only an admin can create giveaways here.");
    const parts = (ctx.match || "").trim().split(/\s+/);
    if (parts.length < 4) return ctx.reply("Usage: /newgiveaway <prizeUSDC> <winners> <random|first|split> <drawInBlocks> [title]");
    const [prize, winners, rule, drawIn, ...titleParts] = parts;
    try {
      const r = await service.hostGiveaway({
        prize,
        winners: Number(winners),
        rule,
        drawIn: Number(drawIn),
        title: titleParts.join(" ") || "Giveaway via Telegram",
      });
      await ctx.reply(`Giveaway #${r.id} created and funded. tx ${r.tx}`);
    } catch (e: any) {
      await ctx.reply(`Could not create giveaway: ${e.shortMessage || e.message || e}`);
    }
  });

  // /newpoll <closeInBlocks> | question | option1 | option2 | ...
  bot.command("newpoll", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return ctx.reply("Only an admin can create polls here.");
    const segs = (ctx.match || "").split("|").map((s) => s.trim());
    const closeIn = Number(segs[0]);
    const question = segs[1];
    const options = segs.slice(2).filter(Boolean);
    if (!Number.isInteger(closeIn) || !question || options.length < 2)
      return ctx.reply("Usage: /newpoll <closeInBlocks> | question | option1 | option2 | ...");
    try {
      const r = await service.hostPoll({ options, closeIn, question });
      await ctx.reply(`Poll #${r.id} created. tx ${r.tx}`);
    } catch (e: any) {
      await ctx.reply(`Could not create poll: ${e.shortMessage || e.message || e}`);
    }
  });

  bot.catch((err) => console.error("[bot] error:", err));
  return bot;
}
