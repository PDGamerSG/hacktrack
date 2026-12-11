import { sendNotification, WebPushError } from "web-push";
import { markPayoutReminded, readDatabase, removeSubscriptions, writeDatabase } from "./db.ts";
import { checkinState } from "./checkins.ts";
import { digestLines, payoutReminders, sendDiscord } from "./digest.ts";
import { sendReminderEmails } from "./email.ts";
import { syncAll } from "./gcal.ts";
import type { CatalogEvent } from "./catalog.ts";
import { reminderDue, reminderText, type PushSubscriptionRecord } from "./model.ts";
import { sourceName } from "./catalog-sources.ts";

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";
export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

interface Message {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Sends one message to every subscribed device. Expired subscriptions are removed. */
export async function broadcast(messages: Message[], only?: PushSubscriptionRecord[]) {
  if (!pushConfigured() || !messages.length) return { sent: 0, failed: 0 };
  const subscriptions = only ?? (await readDatabase()).subscriptions;
  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || "https://hack.pallabdas.me",
    publicKey: process.env.VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  };
  const gone: string[] = [];
  let sent = 0, failed = 0;
  await Promise.all(
    subscriptions.flatMap((sub) =>
      messages.map(async (message) => {
        try {
          await sendNotification(sub, JSON.stringify(message), { vapidDetails, TTL: 12 * 3600, urgency: "normal" });
          sent++;
        } catch (error) {
          failed++;
          if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) gone.push(sub.endpoint);
        }
      }),
    ),
  );
  await removeSubscriptions([...new Set(gone)]);
  return { sent, failed };
}

/** Called once a day by the cron job. */
export async function sendDueReminders(newEvents: CatalogEvent[] = []) {
  const now = Date.now();
  const db = await readDatabase();
  const due = db.hackathons.filter((h) => reminderDue(h, now));
  const messages: Message[] = due.map((h) => ({ ...reminderText(h, now), url: "/timeline", tag: `reminder-${h.id}` }));

  const highlighted = newEvents.filter((e) => e.sources.some((s) => s.id === "wemakedevs" || s.id === "devpost"));
  if (newEvents.length) {
    const names = highlighted.slice(0, 3).map((e) => e.name).join(", ");
    const counts = Object.entries(
      newEvents.reduce<Record<string, number>>((acc, e) => {
        const id = e.sources[0]?.id ?? "other";
        acc[id] = (acc[id] ?? 0) + 1;
        return acc;
      }, {}),
    )
      .map(([id, n]) => `${n} on ${sourceName(id)}`)
      .join(", ");
    messages.push({
      title: `${newEvents.length} new hackathon${newEvents.length === 1 ? "" : "s"} found`,
      body: names ? `${names}${highlighted.length > 3 ? " and more" : ""}. ${counts}.` : counts,
      url: "/found",
      tag: "new-hackathons",
    });
  }

  // A missing check-in: the captain (or anyone) should post one.
  for (const h of db.hackathons) {
    if (checkinState(h, now).state !== "missing") continue;
    messages.push({ title: `${h.name}: check-in missing`, body: `No update for a while.${h.captain ? ` ${h.captain}, how is it going?` : " How is it going?"}`, url: `/hackathons/${h.id}`, tag: `checkin-${h.id}` });
  }
  const payouts = payoutReminders(db, now);
  for (const [id, day] of payouts) {
    const h = db.hackathons.find((x) => x.id === id)!;
    messages.push({ title: `${h.name}: prize not paid yet`, body: `${day} days since it was announced. Chase the organizers${h.payout?.representative ? `, ${h.payout.representative}` : ""}.`, url: `/hackathons/${id}`, tag: `payout-${id}` });
  }

  let discord = "off";
  if (db.settings.discordWebhook) {
    const lines = digestLines(db, now);
    try {
      if (lines.length) await sendDiscord(db.settings.discordWebhook, `**Hacktrack daily**\n${lines.join("\n")}`);
      discord = lines.length ? "sent" : "nothing to say";
    } catch (error) {
      discord = error instanceof Error ? error.message : "failed";
    }
  }

  const base = (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, "");
  const email = await sendReminderEmails(db.hackathons, db.team, now, base);
  // Repairs the calendar once a day: catches edits whose sync failed, and keeps "submitted" current.
  const calendar = await syncAll(db.hackathons).catch((error: Error) => ({ synced: 0, failed: 1, errors: [error.message] }));

  const result = await broadcast(messages, db.subscriptions);
  await markPayoutReminded(payouts);
  if (due.length) {
    const ids = new Set(due.map((h) => h.id));
    const stamp = new Date(now).toISOString();
    await writeDatabase((d) => {
      for (const h of d.hackathons) if (ids.has(h.id)) h.lastRemindedAt = stamp;
    });
  }
  return { reminders: due.length, newEvents: newEvents.length, payouts: payouts.size, discord, email, calendar, ...result };
}
