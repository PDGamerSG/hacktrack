/** After the deadline: the result, the prize money until it is paid and split, and the retro. */
import { DAY_MS, type Hackathon } from "./model.ts";

export const RESULTS = [
  { id: "waiting", label: "Waiting for results" },
  { id: "no_prize", label: "No prize" },
  { id: "finalist", label: "Finalist" },
  { id: "won", label: "Won a prize" },
] as const;
export type Result = (typeof RESULTS)[number]["id"];

export interface Outcome {
  result: Result;
  /** "1st place", "Best use of X". */
  placement: string;
  /** What was won, as announced: "$1,000", "Swag". */
  prize: string;
  resultsUrl: string;
  resultsAt: string;
  notes: string;
}

export const PAYOUT_STAGES = [
  { id: "announced", label: "Prize announced" },
  { id: "claim_email", label: "Claim email received" },
  { id: "forms_sent", label: "Forms and details sent" },
  { id: "paid", label: "Paid" },
] as const;
export type PayoutStage = (typeof PAYOUT_STAGES)[number]["id"];

export interface SplitShare {
  member: string;
  /** Amount for this person, in the payout's currency. */
  share: number;
  /** The representative has passed it on. */
  transferred: boolean;
}

/** Status only. Never store bank, tax or payment details here. */
export interface Payout {
  /** Team member who receives the prize and splits it. */
  representative: string;
  amount: number;
  currency: string;
  stage: PayoutStage;
  announcedAt: string;
  /** When each stage was reached. */
  stageAt: Partial<Record<PayoutStage, string>>;
  split: SplitShare[];
  /** Days after the announcement already reminded about (14, 30, 60). */
  reminded?: number[];
}

export interface Retro {
  wentWell: string;
  improve: string;
  at: string;
  by: string;
}

/** Retro actions are capped: fewer actions, each with an owner and a date, actually get done. */
export const MAX_RETRO_ACTIONS = 3;
export const PAYOUT_REMINDER_DAYS = [14, 30, 60] as const;

/** The latest reminder milestone reached and not yet sent, for an unpaid prize. */
export function payoutReminderDue(h: Pick<Hackathon, "payout">, now = Date.now()): number | null {
  const p = h.payout;
  if (!p || p.stage === "paid" || !p.announcedAt) return null;
  const days = (now - Date.parse(p.announcedAt)) / DAY_MS;
  const reached = PAYOUT_REMINDER_DAYS.filter((d) => days >= d && !p.reminded?.includes(d));
  return reached.length ? reached[reached.length - 1] : null;
}

export const daysWaiting = (p: Payout, now = Date.now()) => (p.announcedAt ? Math.floor((now - Date.parse(p.announcedAt)) / DAY_MS) : 0);

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const iso = (v: unknown) => {
  const s = str(v, 64);
  return s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : "";
};
const money = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};
const httpUrl = (v: unknown) => {
  const s = str(v, 2000);
  return /^https?:\/\//i.test(s) ? s : "";
};

export function parseOutcome(body: unknown): { ok: true; value: Outcome } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the result as an object." };
  const b = body as Record<string, unknown>;
  if (!RESULTS.some((r) => r.id === b.result)) return { ok: false, error: "Pick a result." };
  if (str(b.resultsUrl, 2000) && !httpUrl(b.resultsUrl)) return { ok: false, error: "The results link must start with http(s)://." };
  return {
    ok: true,
    value: {
      result: b.result as Result,
      placement: str(b.placement, 200),
      prize: str(b.prize, 200),
      resultsUrl: httpUrl(b.resultsUrl),
      resultsAt: iso(b.resultsAt),
      notes: str(b.notes, 2000),
    },
  };
}

/** Validates a payout. `stageAt` and `announcedAt` are kept by the server, not sent. */
export function parsePayout(body: unknown): { ok: true; value: Omit<Payout, "stageAt" | "announcedAt" | "reminded"> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the payout as an object." };
  const b = body as Record<string, unknown>;
  if (!PAYOUT_STAGES.some((s) => s.id === b.stage)) return { ok: false, error: "Pick how far the prize claim got." };
  const split = Array.isArray(b.split) ? b.split.slice(0, 20) : [];
  return {
    ok: true,
    value: {
      representative: str(b.representative, 80),
      amount: money(b.amount),
      currency: str(b.currency, 10).toUpperCase() || "USD",
      stage: b.stage as PayoutStage,
      split: split
        .map((s) => {
          const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
          return { member: str(o.member, 80), share: money(o.share), transferred: o.transferred === true };
        })
        .filter((s) => s.member),
    },
  };
}

export function parseRetro(body: unknown): { ok: true; value: Pick<Retro, "wentWell" | "improve"> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the retro as an object." };
  const b = body as Record<string, unknown>;
  const value = { wentWell: str(b.wentWell, 3000), improve: str(b.improve, 3000) };
  if (!value.wentWell && !value.improve) return { ok: false, error: "Write what went well or what to change." };
  return { ok: true, value };
}
