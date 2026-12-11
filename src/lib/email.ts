/**
 * Email reminders through Resend's API (no SDK: one HTTPS call). The daily job emails everyone on
 * the team list who has an email address when a deadline, a start or a registration close is
 * coming up, or tickets are due within a day.
 *
 * Set RESEND_API_KEY, and EMAIL_FROM such as "Hacktrack <reminders@your-domain>" once the domain
 * is verified in Resend. Without EMAIL_FROM, Resend's test sender is used, which only delivers to
 * the Resend account's own address.
 */
import { checkinState } from "./checkins.ts";
import { DAY_MS, phase, type Hackathon } from "./model.ts";
import type { Member } from "./team.ts";

const HOUR = 3_600_000;

export interface EmailConfig {
  apiKey: string;
  from: string;
}

export function emailConfig(env: Record<string, string | undefined> = process.env): EmailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, from: env.EMAIL_FROM?.trim() || "Hacktrack <onboarding@resend.dev>" };
}

export interface ReminderItem {
  hackathon: Hackathon;
  /** Sorts the email: sooner first. */
  at: number;
  text: string;
}

const left = (ms: number) => {
  const h = Math.round(ms / HOUR);
  return h < 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.round(ms / DAY_MS)} days`;
};

/**
 * What is coming up. The job runs once a day, so each window is one day wide and every
 * milestone is mentioned once: the deadline 7 days, 2 days and 1 day ahead; the start and
 * a registration close within a day (registration also 2 days ahead); a missing check-in; tickets
 * due within a day. Hackathons that are
 * submitted, ended, or have reminders turned off are left out.
 */
export function reminderItems(hackathons: Hackathon[], now = Date.now()): ReminderItem[] {
  const items: ReminderItem[] = [];
  const within = (ms: number, days: number) => ms > (days - 1) * DAY_MS && ms <= days * DAY_MS;
  for (const h of hackathons) {
    if (h.status === "submitted" || h.remindEveryDays === 0 || phase(h, now) === "ended") continue;
    const end = Date.parse(h.endAt) - now;
    if (within(end, 1) || within(end, 2) || within(end, 7)) {
      const open = (h.tickets ?? []).filter((t) => t.status !== "done").length;
      items.push({ hackathon: h, at: Date.parse(h.endAt), text: `Submission deadline in ${left(end)}${open ? `, ${open} open ticket${open === 1 ? "" : "s"}` : ""}.` });
    }
    const start = Date.parse(h.startAt) - now;
    if (phase(h, now) === "upcoming" && within(start, 1)) items.push({ hackathon: h, at: Date.parse(h.startAt), text: `Starts in ${left(start)}.` });
    const reg = Date.parse(h.registerBy ?? "") - now;
    if (Number.isFinite(reg) && (within(reg, 1) || within(reg, 2))) items.push({ hackathon: h, at: now + reg, text: `Registration closes in ${left(reg)}. Register if you have not.` });
    if (checkinState(h, now).state === "missing")
      items.push({ hackathon: h, at: now, text: `No check-in for a while.${h.captain ? ` ${h.captain}, post one on the hackathon page.` : " Post one on the hackathon page."}` });
    for (const t of h.tickets ?? []) {
      const due = Date.parse(t.dueAt) - now;
      if (t.status !== "done" && Number.isFinite(due) && due > -DAY_MS && due <= DAY_MS)
        items.push({ hackathon: h, at: now + due, text: `Ticket #${t.number} “${t.title}” ${due < 0 ? "is overdue" : `is due in ${left(due)}`}${t.assignee ? ` (${t.assignee})` : " (nobody on it)"}.` });
    }
  }
  return items.sort((a, b) => a.at - b.at);
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The reminder email: subject, plain text and HTML, grouped by hackathon. */
export function reminderEmail(items: ReminderItem[], base = "") {
  const groups = new Map<string, { h: Hackathon; lines: string[] }>();
  for (const item of items) {
    const g = groups.get(item.hackathon.id) ?? { h: item.hackathon, lines: [] };
    g.lines.push(item.text);
    groups.set(item.hackathon.id, g);
  }
  const list = [...groups.values()];
  const first = list[0]?.h.name ?? "";
  const subject = list.length === 1 ? `Hacktrack: ${first}` : `Hacktrack: ${first} and ${list.length - 1} more coming up`;
  const link = (h: Hackathon) => (base ? `${base}/hackathons/${h.id}` : h.url);
  const text = list.map((g) => `${g.h.name}\n${g.lines.map((l) => `- ${l}`).join("\n")}\n${link(g.h)}`).join("\n\n");
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;color:#262433">
<h2 style="margin:0 0 12px">Coming up</h2>
${list
  .map(
    (g) => `<div style="margin:0 0 16px;padding:12px 14px;border:1px solid #e5e5ed;border-radius:10px">
<a href="${escape(link(g.h))}" style="font-weight:700;color:#6341cc;text-decoration:none">${escape(g.h.name)}</a>
<ul style="margin:8px 0 0;padding-left:18px">${g.lines.map((l) => `<li>${escape(l)}</li>`).join("")}</ul>
</div>`,
  )
  .join("\n")}
<p style="color:#6c6878;font-size:13px">Sent by Hacktrack to the team. Turn reminders off for a hackathon on its timeline card.</p>
</div>`;
  return { subject, text, html };
}

/** Sends one email through Resend. */
export async function sendEmail(config: EmailConfig, to: string[], message: { subject: string; text: string; html: string }, fetcher: typeof fetch = fetch) {
  if (!to.length) return;
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.from, to, subject: message.subject, text: message.text, html: message.html }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(`Email not sent: ${data.message || `HTTP ${response.status}`}`);
  }
}

export const recipients = (team: Member[]) => [...new Set(team.map((m) => m.email?.trim().toLowerCase()).filter((e): e is string => Boolean(e)))];

/** The daily email. Returns what happened, for the cron's log. */
export async function sendReminderEmails(hackathons: Hackathon[], team: Member[], now = Date.now(), base = "", config = emailConfig()) {
  if (!config) return "off";
  const to = recipients(team);
  if (!to.length) return "no team emails";
  const items = reminderItems(hackathons, now);
  if (!items.length) return "nothing coming up";
  try {
    await sendEmail(config, to, reminderEmail(items, base));
    return `sent to ${to.length}`;
  } catch (error) {
    return (error as Error).message;
  }
}
