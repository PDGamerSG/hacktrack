/** The daily digest: what needs attention today, for push and for the team's Discord channel. */
import { checkinState } from "./checkins.ts";
import { DAY_MS, phase, type Database } from "./model.ts";
import { checkpointStatus } from "./rules.ts";
import { daysWaiting, payoutReminderDue } from "./results.ts";
import { isStale } from "./tickets.ts";
import { hackathonDays } from "./load.ts";

export const DISCORD_HOSTS = new Set(["discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"]);

/** Accepts only a Discord webhook address, so the digest cannot be sent anywhere else. */
export function parseDiscordWebhook(value: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { ok: true, url: "" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "That is not a web address." };
  }
  if (url.protocol !== "https:" || !DISCORD_HOSTS.has(url.hostname) || !/^\/api\/webhooks\/\d+\/[\w-]+\/?$/.test(url.pathname))
    return { ok: false, error: "Paste a Discord webhook address: https://discord.com/api/webhooks/…" };
  return { ok: true, url: url.toString() };
}

export async function sendDiscord(webhook: string, content: string) {
  const checked = parseDiscordWebhook(webhook);
  if (!checked.ok || !checked.url) throw new Error("No valid Discord webhook is saved.");
  const response = await fetch(checked.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: content.slice(0, 1990), username: "Hacktrack", allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Discord answered HTTP ${response.status}.`);
}

const hours = (ms: number) => Math.round(ms / 3_600_000);

/**
 * One line per thing that needs someone: missing check-ins, late checkpoints, deadlines within
 * two days with open work, stale tickets, unclaimed prizes. Empty when nothing does.
 */
export function digestLines(db: Pick<Database, "hackathons">, now = Date.now()) {
  const lines: string[] = [];
  for (const h of db.hackathons) {
    const p = phase(h, now);
    const who = h.captain ? ` (${h.captain})` : "";
    if (p === "live" && h.status !== "submitted") {
      const c = checkinState(h, now);
      if (c.state === "missing" || c.state === "due") lines.push(`• **${h.name}**: no check-in for ${hours(c.since)} h${who}`);
      const last = h.checkins?.at(-1);
      if (last && last.health !== "on_track") lines.push(`• **${h.name}**: ${last.health === "off_track" ? "off track" : "at risk"}${last.blockers ? `, blocked on ${last.blockers.slice(0, 120)}` : ""}`);
      const { late } = checkpointStatus(h, now);
      if (late.length) lines.push(`• **${h.name}**: behind on ${late.map((x) => x.label.toLowerCase()).join(", ")}`);
      const left = Date.parse(h.endAt) - now;
      const open = (h.tickets ?? []).filter((t) => t.status !== "done");
      if (left < 2 * DAY_MS && open.length) lines.push(`• **${h.name}**: ${hours(left)} h left, ${open.length} open ticket${open.length === 1 ? "" : "s"}`);
      const stale = open.filter((t) => isStale(t, hackathonDays(h), now));
      for (const t of stale.slice(0, 3)) lines.push(`• **${h.name}**: #${t.number} ${t.title} has not moved${t.assignee ? ` (${t.assignee})` : ""}`);
    }
    if (h.payout && h.payout.stage !== "paid") {
      const days = daysWaiting(h.payout, now);
      if (days >= 14) lines.push(`• **${h.name}**: prize not paid after ${days} days${h.payout.representative ? ` (${h.payout.representative})` : ""}`);
    }
  }
  return lines;
}

/** Hackathons whose unpaid prize reached a reminder milestone (14, 30, 60 days) today. */
export function payoutReminders(db: Pick<Database, "hackathons">, now = Date.now()) {
  const due = new Map<string, number>();
  for (const h of db.hackathons) {
    const day = payoutReminderDue(h, now);
    if (day) due.set(h.id, day);
  }
  return due;
}
