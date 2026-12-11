import type { AiSettings } from "./ai-providers.ts";
import { safeUrl } from "./catalog.ts";
import { isImageId } from "./images.ts";
import type { Checkin } from "./checkins.ts";
import type { Outcome, Payout, Retro } from "./results.ts";
import type { CheckpointMark, PrizeTrack, Rules, SubmissionStage } from "./rules.ts";
import type { Member } from "./team.ts";
import type { Ticket } from "./tickets.ts";
import type { HackathonLink, Step } from "./workflow.ts";

export const DAY_MS = 86_400_000;
export const REMINDER_OPTIONS = [0, 1, 2, 3, 7] as const;
export type ReminderDays = (typeof REMINDER_OPTIONS)[number];
export type SubmissionStatus = "not_submitted" | "submitted";
export type Phase = "upcoming" | "live" | "ended";

export interface Hackathon {
  id: string;
  name: string;
  url: string;
  /** ISO timestamp. Empty when the start is unknown. */
  startAt: string;
  /** ISO timestamp of the end or submission deadline. */
  endAt: string;
  /** ISO timestamp when registration closes, for hackathons that start later. Empty or missing when unknown. */
  registerBy?: string;
  status: SubmissionStatus;
  remindEveryDays: ReminderDays;
  notes: string;
  /** Id of a picture attached to the notes, served at /api/images/<id>. Empty or missing when there is none. */
  notesImage?: string;
  /** Place in the shared drag-and-drop order on the timeline. Missing until someone drags. */
  position?: number;
  /** Workflow steps by stage. Missing until the first one is added. */
  steps?: Step[];
  /** Repository, posts, submission documents and other links. Missing until the first one is added. */
  links?: HackathonLink[];
  /** Work items anyone can pick up. Missing until the first one is added. */
  tickets?: Ticket[];
  /** Last ticket number handed out, so numbers are never reused after a delete. */
  ticketSeq?: number;
  /** The one team member who answers for this hackathon: check-ins, submission. */
  captain?: string;
  /** Short status updates: health, blockers, help needed. Oldest first. */
  checkins?: Checkin[];
  /** What the rules say: judging criteria, eligibility, video limit, who can submit. */
  rules?: Rules;
  /** Prizes and sponsor tracks, and which ones the team is going for. */
  tracks?: PrizeTrack[];
  /** Checkpoints ticked off, by checkpoint id. */
  checkpoints?: Record<string, CheckpointMark>;
  /** How far the submission got. Missing: not started. */
  submission?: SubmissionStage;
  /** The submitted video is a placeholder that still has to be replaced. */
  placeholderVideo?: boolean;
  /** The result once judging is over. */
  outcome?: Outcome;
  /** Prize money: who claims it, how far the claim got, and how it is split. */
  payout?: Payout;
  /** What went well, what to change. Its action items are tickets. */
  retro?: Retro;
  /** "manual", or the catalog source id the hackathon came from. */
  source: string;
  createdAt: string;
  updatedAt: string;
  lastRemindedAt: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  label: string;
  createdAt: string;
}

export interface Database {
  version: 1;
  hackathons: Hackathon[];
  subscriptions: PushSubscriptionRecord[];
  /** The people who use Hacktrack. Names on tickets, steps and check-ins come from here. */
  team: Member[];
  /** anthropicApiKey: the old Claude-only key, still read when `ai` is not set. */
  settings: { anthropicApiKey: string; discordWebhook: string; ai?: AiSettings | null };
}

export const emptyDatabase = (): Database => ({
  version: 1,
  hackathons: [],
  subscriptions: [],
  team: [],
  settings: { anthropicApiKey: "", discordWebhook: "" },
});

const time = (value: string) => (value ? Date.parse(value) : NaN);

export function phase(h: Pick<Hackathon, "startAt" | "endAt">, now = Date.now()): Phase {
  if (time(h.endAt) < now) return "ended";
  if (Number.isFinite(time(h.startAt)) && time(h.startAt) > now) return "upcoming";
  return "live";
}

export function msLeft(h: Pick<Hackathon, "endAt">, now = Date.now()) {
  return time(h.endAt) - now;
}

/**
 * What the big countdown counts to: the start while a hackathon has not begun,
 * then the end (submission deadline).
 */
export function countdown(h: Pick<Hackathon, "startAt" | "endAt">, now = Date.now()) {
  if (phase(h, now) === "upcoming") return { to: "start" as const, ms: time(h.startAt) - now };
  return { to: "end" as const, ms: time(h.endAt) - now };
}

/** Time until registration closes; NaN when no registration deadline is set. */
export function registrationLeft(h: Pick<Hackathon, "registerBy">, now = Date.now()) {
  return time(h.registerBy ?? "") - now;
}

/** Short form for "starts in" figures: "3 days 2h", "5h", "less than 1 hour". */
export function startsInLabel(ms: number) {
  if (ms <= 0) return "now";
  return timeLeftLabel(ms).replace(/ left$/, "").replace(/^Less than 1 hour$/, "less than 1 hour");
}

export function timeLeftLabel(ms: number) {
  if (ms <= 0) return "Ended";
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / 3_600_000);
  if (days === 0) return hours === 0 ? "Less than 1 hour left" : `${hours}h left`;
  return `${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours}h` : ""} left`;
}

/** Short form for big countdown figures: "3d 2h", "5h", "<1h", "Ended". */
export function shortLeftLabel(ms: number) {
  if (ms <= 0) return "Ended";
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / 3_600_000);
  if (days === 0) return hours === 0 ? "<1h" : `${hours}h`;
  return hours ? `${days}d ${hours}h` : `${days}d`;
}

/** The open, not yet submitted hackathon with the nearest deadline. */
export function nextDue(list: Hackathon[], now = Date.now()) {
  return sortByDeadline(list, now).find((h) => h.status !== "submitted" && phase(h, now) !== "ended");
}

export interface Summary {
  total: number;
  live: number;
  upcoming: number;
  submitted: number;
  notSubmitted: number;
  missed: number;
}

export function summarize(list: Hackathon[], now = Date.now()): Summary {
  const out: Summary = { total: list.length, live: 0, upcoming: 0, submitted: 0, notSubmitted: 0, missed: 0 };
  for (const h of list) {
    const p = phase(h, now);
    if (p === "live") out.live++;
    if (p === "upcoming") out.upcoming++;
    if (h.status === "submitted") out.submitted++;
    else if (p === "ended") out.missed++;
    else out.notSubmitted++;
  }
  return out;
}

/** Open hackathons first, by nearest deadline; ended ones last, most recent first. */
export function sortByDeadline(list: Hackathon[], now = Date.now()) {
  return [...list].sort((a, b) => {
    const ea = phase(a, now) === "ended", eb = phase(b, now) === "ended";
    if (ea !== eb) return ea ? 1 : -1;
    return ea ? time(b.endAt) - time(a.endAt) : time(a.endAt) - time(b.endAt);
  });
}

/**
 * The shared order people set by dragging. Open hackathons nobody has placed yet
 * come first by deadline, then placed ones by position; ended ones stay last.
 */
export function sortByPosition(list: Hackathon[], now = Date.now()) {
  const byDeadline = sortByDeadline(list, now);
  const rank = new Map(byDeadline.map((h, i) => [h.id, i]));
  return byDeadline.sort((a, b) => {
    const ea = phase(a, now) === "ended", eb = phase(b, now) === "ended";
    if (ea !== eb) return ea ? 1 : -1;
    const pa = a.position ?? -Infinity, pb = b.position ?? -Infinity;
    if (pa !== pb) return pa < pb ? -1 : 1;
    return rank.get(a.id)! - rank.get(b.id)!;
  });
}

/**
 * Puts a reordered subset (the cards visible under a filter) back into the full order:
 * the subset keeps the slots it held, in its new order, and every other id stays put.
 */
export function mergeOrder(fullIds: string[], reorderedSubset: string[]) {
  const subset = new Set(reorderedSubset);
  const next = [...reorderedSubset];
  return fullIds.map((id) => (subset.has(id) ? next.shift()! : id));
}

/**
 * A reminder is due when the chosen interval has passed since the last one
 * (or since the hackathon was added), and every day during the final 24 hours.
 * The daily cron can run at any minute within its hour, so allow 3 hours of slack.
 */
export function reminderDue(h: Hackathon, now = Date.now()) {
  if (h.status === "submitted" || h.remindEveryDays === 0) return false;
  const left = msLeft(h, now);
  if (!(left > 0)) return false;
  const since = now - time(h.lastRemindedAt || h.createdAt);
  const slack = 3 * 3_600_000;
  if (left <= DAY_MS) return !h.lastRemindedAt || since >= DAY_MS - slack;
  return since >= h.remindEveryDays * DAY_MS - slack;
}

export function reminderText(h: Hackathon, now = Date.now()) {
  const p = phase(h, now);
  const reg = registrationLeft(h, now);
  const regText = reg > 0 ? ` Registration closes in ${startsInLabel(reg)}.` : "";
  if (p === "upcoming")
    return {
      title: `${h.name}: starts in ${startsInLabel(time(h.startAt) - now)}`,
      body: `Starts ${new Date(h.startAt).toUTCString().slice(0, 22)} UTC.${regText}`,
    };
  return {
    title: `${h.name}: ${timeLeftLabel(msLeft(h, now)).toLowerCase()}`,
    body: "Not submitted yet. Open Hacktrack to mark it done.",
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const iso = (v: unknown) => {
  const s = str(v, 64);
  return s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : "";
};

export type HackathonInput = Pick<
  Hackathon,
  "name" | "url" | "startAt" | "endAt" | "registerBy" | "status" | "remindEveryDays" | "notes" | "notesImage" | "source"
>;

/** Validates a full or partial hackathon payload from a client. */
export function parseHackathonInput(
  body: unknown,
  partial = false,
): { ok: true; value: Partial<HackathonInput> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const value: Partial<HackathonInput> = {};
  const has = (k: string) => k in b && b[k] !== undefined;

  if (!partial || has("url")) {
    const url = str(b.url, 2000);
    if (!safeUrl(url)) return { ok: false, error: "Enter a valid http(s) hackathon link." };
    value.url = url;
  }
  if (!partial || has("name")) {
    const name = str(b.name, 200);
    if (!name) return { ok: false, error: "Enter the hackathon name." };
    value.name = name;
  }
  if (!partial || has("endAt")) {
    const endAt = iso(b.endAt);
    if (!endAt) return { ok: false, error: "Enter when the hackathon ends." };
    value.endAt = endAt;
  }
  if (!partial || has("startAt")) {
    if (str(b.startAt, 64) && !iso(b.startAt)) return { ok: false, error: "The start date is not valid." };
    value.startAt = iso(b.startAt);
  }
  if (value.startAt && value.endAt && Date.parse(value.startAt) > Date.parse(value.endAt))
    return { ok: false, error: "The start must be before the end." };
  if (!partial || has("registerBy")) {
    if (str(b.registerBy, 64) && !iso(b.registerBy)) return { ok: false, error: "The registration deadline is not valid." };
    value.registerBy = iso(b.registerBy);
  }
  if (value.registerBy && value.endAt && Date.parse(value.registerBy) > Date.parse(value.endAt))
    return { ok: false, error: "Registration must close before the hackathon ends." };
  if (!partial || has("status")) {
    const status = b.status ?? "not_submitted";
    if (status !== "submitted" && status !== "not_submitted") return { ok: false, error: "Unknown status." };
    value.status = status;
  }
  if (!partial || has("remindEveryDays")) {
    const days = Number(b.remindEveryDays ?? 0);
    if (!REMINDER_OPTIONS.includes(days as ReminderDays)) return { ok: false, error: "Pick a reminder interval of 1, 2, 3 or 7 days, or off." };
    value.remindEveryDays = days as ReminderDays;
  }
  if (!partial || has("notes")) value.notes = str(b.notes, 4000);
  if (!partial || has("notesImage")) {
    const image = b.notesImage ?? "";
    if (image !== "" && !isImageId(image)) return { ok: false, error: "The notes image is not valid. Add it again." };
    value.notesImage = image as string;
  }
  if (!partial || has("source")) value.source = str(b.source, 40) || "manual";
  return { ok: true, value };
}

/** Request time for server components (rendered per request after `connection()`). */
export const requestTime = () => Date.now();
