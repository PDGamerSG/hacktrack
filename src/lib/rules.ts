/** What a hackathon's rules ask for, its prize tracks, timing checkpoints and the submission checklist. */
import { isTaken, workStart } from "./checkins.ts";
import type { Hackathon } from "./model.ts";

export interface Criterion {
  id: string;
  name: string;
  /** Share of the score in percent. 0 when the rules give no weights. */
  weight: number;
  /** Where the submission shows it: a demo moment, a README section. Empty means nothing yet. */
  evidence: string;
}

export interface Rules {
  criteria: Criterion[];
  eligibility: string;
  /** What the rules say about work started before the event, and posting it elsewhere. */
  reusePolicy: string;
  /** Longest demo video allowed, in minutes. 0 when not stated. */
  videoMaxMinutes: number;
  /** How many prize tracks a project can enter. 0 when not limited. */
  maxTracks: number;
  /** Team member whose platform account submits. */
  submitter: string;
  notes: string;
  /** When Claude last read the rules from the hackathon page. */
  extractedAt?: string;
}

export interface PrizeTrack {
  id: string;
  name: string;
  sponsor: string;
  prize: string;
  /** What the sponsor requires: use of their API, a "how we used it" paragraph… */
  requirements: string;
  /** Team member answering for this track. */
  owner: string;
  /** The team is going for it. */
  targeting: boolean;
  /** Ids of the tickets made for it, so they are not made twice. */
  ticketIds?: string[];
  createdAt: string;
}

export interface CheckpointMark {
  doneAt: string;
  by: string;
}

export type SubmissionStage = "draft" | "submitted" | "visible" | "final";
export const SUBMISSION_STAGES: { id: SubmissionStage | ""; label: string }[] = [
  { id: "", label: "Not started" },
  { id: "draft", label: "Draft saved" },
  { id: "submitted", label: "Submitted" },
  { id: "visible", label: "Approved and visible" },
  { id: "final", label: "Final check done" },
];
export const isSubmitted = (stage: SubmissionStage | "" | undefined) => stage === "submitted" || stage === "visible" || stage === "final";

export const MAX_TRACKS = 50;
export const MAX_CRITERIA = 20;
export const emptyRules = (): Rules => ({ criteria: [], eligibility: "", reusePolicy: "", videoMaxMinutes: 0, maxTracks: 0, submitter: "", notes: "" });

export const targeted = (h: Pick<Hackathon, "tracks">) => (h.tracks ?? []).filter((t) => t.targeting);
/** The team is going for more prize tracks than the rules allow. */
export const overTrackCap = (h: Pick<Hackathon, "tracks" | "rules">) => Boolean(h.rules?.maxTracks && targeted(h).length > h.rules.maxTracks);

/* Checkpoints, placed by share of the hackathon's window. From judges' and winners' advice:
   one end-to-end path by halfway, the video about two hours before the end. */
export const CHECKPOINTS = [
  { id: "idea", label: "Idea locked", hint: "One sentence that says what it is and who it is for.", share: 0.15 },
  { id: "core", label: "One path works end to end", hint: "Fake everything but the core claim. Record a short backup capture.", share: 0.5 },
  { id: "writeup", label: "Write-up started", hint: "First sentence says what the product is. Map each judging criterion to evidence.", share: 0.7 },
  { id: "draft", label: "Early draft submitted", hint: "Some platforms check eligibility only for early submissions.", share: 0.8 },
  { id: "video", label: "Demo video recorded", hint: "Within the length limit, narrated, at least 720p, checked in a private window.", share: 0.9 },
] as const;
export type CheckpointId = (typeof CHECKPOINTS)[number]["id"];
export const isCheckpointId = (v: unknown): v is CheckpointId => CHECKPOINTS.some((c) => c.id === v);

const HOUR = 3_600_000;

/** Each checkpoint with its due time and whether someone ticked it. Empty when the window is unknown. */
export function checkpointTimes(h: Hackathon) {
  const start = workStart(h), end = Date.parse(h.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const length = end - start;
  return CHECKPOINTS.map((c) => {
    let dueAt = start + length * c.share;
    if (c.id === "video") dueAt = Math.max(start, Math.min(dueAt, end - 2 * HOUR));
    return { ...c, dueAt, mark: h.checkpoints?.[c.id] };
  });
}

/**
 * Checkpoints that have passed without a tick, and the next one coming up. Nothing counts as
 * late on a hackathon the team has not taken on, or once it is submitted.
 */
export function checkpointStatus(h: Hackathon, now = Date.now()) {
  const list = checkpointTimes(h);
  const watched = isTaken(h) && h.status !== "submitted";
  return { list, late: watched ? list.filter((c) => !c.mark && c.dueAt < now) : [], next: list.find((c) => !c.mark && c.dueAt >= now) };
}

/**
 * Submission steps drawn from the rules: the mechanical mistakes that disqualify good entries
 * (long or private videos, private repos, single-commit repos, missing teammates, unselected tracks).
 */
export function submissionChecklist(h: Hackathon): string[] {
  const r = h.rules;
  const minutes = r?.videoMaxMinutes || 3;
  const items = [
    `Demo video: under ${minutes} min, narrated, 720p or better, opens in a private window`,
    "Repository is public and has more than one commit",
    "Demo or try-it link works in a private window",
    "README: the first sentence says what it is",
    "Every teammate is added to the team on the hackathon platform",
    "Early draft submitted, then the final version before the deadline",
    "Final check: every link opens and the video is not a placeholder",
  ];
  if (r?.eligibility) items.push("Eligibility confirmed for every teammate");
  if (r?.reusePolicy) items.push("Work from before the event is disclosed as the rules ask");
  const tracks = targeted(h);
  if (tracks.length) {
    items.push("Prize tracks selected in the submission form");
    for (const t of tracks) items.push(`“How we used ${t.sponsor || "it"}” paragraph for ${t.name}`);
  }
  return items;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const count = (v: unknown, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};

/** Validates rules sent by the page. Every field is optional; missing ones stay as they are. */
export function parseRulesInput(body: unknown): { ok: true; value: Partial<Rules> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the rules as an object." };
  const b = body as Record<string, unknown>;
  const value: Partial<Rules> = {};
  if ("criteria" in b) {
    if (!Array.isArray(b.criteria)) return { ok: false, error: "Judging criteria must be a list." };
    if (b.criteria.length > MAX_CRITERIA) return { ok: false, error: `Up to ${MAX_CRITERIA} judging criteria.` };
    value.criteria = b.criteria
      .map((c) => {
        const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
        return { id: str(o.id, 64) || crypto.randomUUID(), name: str(o.name, 120), weight: count(o.weight, 100), evidence: str(o.evidence, 500) };
      })
      .filter((c) => c.name);
  }
  for (const key of ["eligibility", "reusePolicy", "notes"] as const) if (key in b) value[key] = str(b[key], 2000);
  if ("submitter" in b) value.submitter = str(b.submitter, 80);
  if ("videoMaxMinutes" in b) value.videoMaxMinutes = count(b.videoMaxMinutes, 60);
  if ("maxTracks" in b) value.maxTracks = count(b.maxTracks, 50);
  return { ok: true, value };
}

export type TrackInput = Pick<PrizeTrack, "name" | "sponsor" | "prize" | "requirements" | "owner" | "targeting">;

export function parseTrackInput(body: unknown, partial = false): { ok: true; value: Partial<TrackInput> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const has = (k: string) => k in b && b[k] !== undefined;
  const value: Partial<TrackInput> = {};
  if (!partial || has("name")) {
    const name = str(b.name, 200);
    if (!name) return { ok: false, error: "Write the prize or track name." };
    value.name = name;
  }
  if (!partial || has("sponsor")) value.sponsor = str(b.sponsor, 120);
  if (!partial || has("prize")) value.prize = str(b.prize, 120);
  if (!partial || has("requirements")) value.requirements = str(b.requirements, 2000);
  if (!partial || has("owner")) value.owner = str(b.owner, 80);
  if (!partial || has("targeting")) value.targeting = b.targeting === true;
  if (partial && Object.keys(value).length === 0) return { ok: false, error: "Nothing to change." };
  return { ok: true, value };
}
