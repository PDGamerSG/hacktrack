/**
 * Google Calendar sync: each hackathon becomes up to three events on one shared calendar
 * (registration closes, the event window, the submission deadline). A Google service account
 * writes them, so no one signs in. Event ids come from the hackathon id, so nothing extra is
 * stored: an edit rewrites the same events, a delete removes them.
 *
 * Set GOOGLE_CALENDAR_ID and GOOGLE_SERVICE_ACCOUNT_JSON (the downloaded key file's contents).
 * Without them, every function here does nothing.
 */
import { createSign } from "node:crypto";
import type { Hackathon } from "./model.ts";

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

export interface CalendarConfig {
  calendarId: string;
  account: ServiceAccount;
}

/** Reads the settings from the environment. Null when the sync is not set up. */
export function calendarConfig(env: Record<string, string | undefined> = process.env): CalendarConfig | null {
  const calendarId = env.GOOGLE_CALENDAR_ID?.trim();
  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!calendarId || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    // Pasted keys sometimes keep "\n" as two characters.
    return { calendarId, account: { client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, "\n") } };
  } catch {
    return null;
  }
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** A signed request for an access token (RFC 7523), valid for an hour. */
export function signedAssertion(account: ServiceAccount, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: account.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 }),
  );
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(account.private_key);
  return `${header}.${claims}.${b64url(signature)}`;
}

let cached: { token: string; expires: number; email: string } | null = null;

async function accessToken(account: ServiceAccount) {
  if (cached && cached.email === account.client_email && cached.expires > Date.now() + 60_000) return cached.token;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signedAssertion(account) }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!response.ok || !data.access_token) throw new Error(`Google sign-in failed: ${data.error_description || data.error || response.status}`);
  cached = { token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000, email: account.client_email };
  return data.access_token;
}

export type EventKind = "deadline" | "window" | "registration";
const KIND_CODE: Record<EventKind, string> = { deadline: "0", window: "1", registration: "2" };

/** Google event ids allow only 0-9 and a-v. A hackathon id is hex, so "ht" + hex + a digit fits. */
export const eventId = (hackathonId: string, kind: EventKind) => `ht${hackathonId.replace(/[^0-9a-f]/gi, "").toLowerCase()}${KIND_CODE[kind]}`;

const appUrl = (env: Record<string, string | undefined> = process.env) => {
  const host = env.APP_URL || env.VERCEL_PROJECT_PRODUCTION_URL || "";
  return host ? (host.startsWith("http") ? host : `https://${host}`).replace(/\/$/, "") : "";
};

export interface CalendarEvent {
  id: string;
  summary: string;
  description: string;
  start: { dateTime: string };
  end: { dateTime: string };
  status: "confirmed";
  transparency: "opaque" | "transparent";
  source?: { title: string; url: string };
  reminders: { useDefault: false; overrides: { method: "popup"; minutes: number }[] };
}

const HALF_HOUR = 30 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** The events a hackathon should have right now, by kind. Missing kinds should not exist. */
export function eventsFor(h: Hackathon, base = appUrl()): Partial<Record<EventKind, CalendarEvent>> {
  const end = Date.parse(h.endAt);
  if (!Number.isFinite(end)) return {};
  const page = base ? `${base}/hackathons/${h.id}` : "";
  const description = [h.notes?.slice(0, 600), `Hackathon page: ${h.url}`, page && `In Hacktrack: ${page}`].filter(Boolean).join("\n\n");
  const done = h.status === "submitted";
  const make = (kind: EventKind, summary: string, from: number, to: number, reminders: number[], busy: boolean): CalendarEvent => ({
    id: eventId(h.id, kind),
    summary,
    description,
    start: { dateTime: iso(from) },
    end: { dateTime: iso(to) },
    status: "confirmed",
    transparency: busy ? "opaque" : "transparent",
    ...(page ? { source: { title: "Hacktrack", url: page } } : {}),
    reminders: { useDefault: false, overrides: reminders.map((minutes) => ({ method: "popup" as const, minutes })) },
  });
  const out: Partial<Record<EventKind, CalendarEvent>> = {
    // Once submitted, the deadline stays on the calendar as a record, without alarms.
    deadline: make("deadline", done ? `✅ Submitted: ${h.name}` : `⏰ Deadline: ${h.name}`, end - HALF_HOUR, end, done ? [] : [24 * 60, 120], !done),
  };
  const start = Date.parse(h.startAt);
  if (Number.isFinite(start) && start < end) out.window = make("window", `🏁 ${h.name}`, start, end, [], false);
  const reg = Date.parse(h.registerBy ?? "");
  if (Number.isFinite(reg) && !done && reg <= end) out.registration = make("registration", `📝 Register by: ${h.name}`, reg - HALF_HOUR, reg, [24 * 60], false);
  return out;
}

type Fetch = typeof fetch;

async function call(config: CalendarConfig, method: string, path: string, body?: unknown, fetcher: Fetch = fetch) {
  const token = await accessToken(config.account);
  return fetcher(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(config.calendarId)}/events${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
}

const failure = async (response: Response, what: string) => {
  const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
  return new Error(`${what}: ${data.error?.message || `HTTP ${response.status}`}`);
};

/**
 * Makes the calendar match one hackathon: writes the events it should have and removes the
 * rest. A deleted event can be written again: updating it with status "confirmed" brings it back.
 */
export async function syncHackathon(h: Hackathon, config = calendarConfig(), fetcher: Fetch = fetch) {
  if (!config) return { skipped: true as const };
  const wanted = eventsFor(h);
  for (const kind of Object.keys(KIND_CODE) as EventKind[]) {
    const id = eventId(h.id, kind);
    const event = wanted[kind];
    if (event) {
      const updated = await call(config, "PUT", `/${id}`, event, fetcher);
      if (updated.ok) continue;
      if (updated.status !== 404) throw await failure(updated, `Could not update the ${kind} event`);
      const created = await call(config, "POST", "", event, fetcher);
      if (!created.ok) throw await failure(created, `Could not add the ${kind} event`);
    } else {
      const removed = await call(config, "DELETE", `/${id}`, undefined, fetcher);
      if (!removed.ok && removed.status !== 404 && removed.status !== 410) throw await failure(removed, `Could not remove the ${kind} event`);
    }
  }
  return { skipped: false as const };
}

/** Removes a deleted hackathon's events. */
export async function removeHackathonEvents(hackathonId: string, config = calendarConfig(), fetcher: Fetch = fetch) {
  if (!config) return;
  for (const kind of Object.keys(KIND_CODE) as EventKind[]) {
    const removed = await call(config, "DELETE", `/${eventId(hackathonId, kind)}`, undefined, fetcher);
    if (!removed.ok && removed.status !== 404 && removed.status !== 410) throw await failure(removed, `Could not remove the ${kind} event`);
  }
}

/** Syncs every hackathon that ended less than 30 days ago, three at a time. */
export async function syncAll(hackathons: Hackathon[], config = calendarConfig(), now = Date.now()) {
  if (!config) return { synced: 0, failed: 0, errors: [] as string[] };
  const queue = hackathons.filter((h) => Date.parse(h.endAt) > now - 30 * 86_400_000);
  let synced = 0;
  const errors: string[] = [];
  async function worker() {
    for (let h = queue.shift(); h; h = queue.shift()) {
      try {
        await syncHackathon(h, config);
        synced++;
      } catch (error) {
        errors.push(`${h.name}: ${(error as Error).message}`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return { synced, failed: errors.length, errors: errors.slice(0, 5) };
}

/** Runs a sync without failing the request that caused it. */
export async function syncQuietly(task: () => Promise<unknown>) {
  try {
    await task();
  } catch (error) {
    console.warn("Google Calendar sync failed:", error);
  }
}
