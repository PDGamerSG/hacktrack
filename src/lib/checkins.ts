/** Check-ins: a short update from the team on a live hackathon. Blockers first, not a status report. */
import { DAY_MS, phase, type Hackathon } from "./model.ts";

export const HEALTH = [
  { id: "on_track", label: "On track" },
  { id: "at_risk", label: "At risk" },
  { id: "off_track", label: "Off track" },
] as const;
export type Health = (typeof HEALTH)[number]["id"];
export const healthLabel = (h: Health) => HEALTH.find((x) => x.id === h)!.label;

export interface Checkin {
  id: string;
  at: string;
  /** Team member who posted it. */
  by: string;
  health: Health;
  /** What is in the way. */
  blockers: string;
  /** Help needed, and from whom. */
  help: string;
  note: string;
}

export const MAX_CHECKINS = 300;
const HOUR = 3_600_000;
const time = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

/** When the hackathon's work window began: its start, or when it was added if that was later. */
export function workStart(h: Pick<Hackathon, "startAt" | "createdAt">) {
  const start = time(h.startAt), added = time(h.createdAt);
  if (Number.isFinite(start) && Number.isFinite(added)) return Math.max(start, added);
  return Number.isFinite(start) ? start : added;
}

/** How often to check in: daily for events of a week or less, every three days for longer ones. */
export function cadenceHours(h: Pick<Hackathon, "startAt" | "endAt" | "createdAt">) {
  const length = time(h.endAt) - workStart(h);
  return length > 7 * DAY_MS ? 72 : 24;
}

export type CheckinState = "not_needed" | "ok" | "due" | "missing";

/**
 * Whether a check-in is expected. Only live, unsubmitted hackathons need them. "due" once a
 * cadence has passed since the last one (or the start); "missing" after one and a half.
 */
export function checkinState(h: Hackathon, now = Date.now()): { state: CheckinState; last?: Checkin; cadence: number; since: number } {
  const last = h.checkins?.at(-1);
  const cadence = cadenceHours(h);
  const since = now - (last ? time(last.at) : workStart(h));
  if (phase(h, now) !== "live" || h.status === "submitted") return { state: "not_needed", last, cadence, since };
  const state = since >= cadence * 1.5 * HOUR ? "missing" : since >= cadence * HOUR ? "due" : "ok";
  return { state, last, cadence, since };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function parseCheckinInput(body: unknown): { ok: true; value: Pick<Checkin, "health" | "blockers" | "help" | "note"> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  if (!HEALTH.some((x) => x.id === b.health)) return { ok: false, error: "Pick how it is going: on track, at risk or off track." };
  return { ok: true, value: { health: b.health as Health, blockers: str(b.blockers, 1000), help: str(b.help, 1000), note: str(b.note, 1000) } };
}
