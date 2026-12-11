import { canonicalEventUrl } from "./catalog.ts";
import {
  emptyDatabase,
  type Database,
  type Hackathon,
  type HackathonInput,
  type PushSubscriptionRecord,
} from "./model.ts";
import { imageDocName, type ImageType, type StoredImage } from "./images.ts";
import { MAX_LINKS, MAX_STEPS, STAGES, type LinkInput, type StageId, type Step, type StepInput } from "./workflow.ts";
import { applyVote, MAX_TICKETS, type Ticket, type TicketInput, type Vote } from "./tickets.ts";
import { createDoc, deleteDoc, readDoc, updateDoc } from "./storage.ts";
import { requestActor, type Actor } from "./actor.ts";
import { MAX_CHECKINS, type Checkin } from "./checkins.ts";
import { collectionOf, diffHackathon, emptyHistory, historyDocName, MAX_EVENTS, type HistoryDoc, type HistoryEvent } from "./history.ts";
import { MAX_RETRO_ACTIONS, type Outcome, type Payout } from "./results.ts";
import {
  emptyRules,
  isCheckpointId,
  isSubmitted,
  MAX_TRACKS,
  submissionChecklist,
  type Rules,
  type SubmissionStage,
  type TrackInput,
} from "./rules.ts";
import { MAX_MEMBERS, sameName, type Member } from "./team.ts";
import type { LinkCheck } from "./workflow.ts";

const DOC = "db";

function normalize(db: Database): Database {
  const base = emptyDatabase();
  return {
    ...base,
    ...db,
    hackathons: db.hackathons ?? [],
    subscriptions: db.subscriptions ?? [],
    team: db.team ?? [],
    settings: { ...base.settings, ...db.settings },
  };
}

export const readDatabase = async () => normalize(await readDoc<Database>(DOC, emptyDatabase));

export const writeDatabase = <R>(change: (db: Database) => R | Promise<R>) =>
  updateDoc<Database, R>(DOC, emptyDatabase, (db) => {
    const normalized = normalize(db);
    Object.assign(db, normalized);
    return change(db);
  });

export async function listHackathons() {
  return (await readDatabase()).hackathons;
}

export function findByUrl(list: Hackathon[], url: string) {
  const key = canonicalEventUrl(url);
  return key ? list.find((h) => canonicalEventUrl(h.url) === key) : undefined;
}

export async function addHackathon(input: HackathonInput) {
  const actor = await requestActor();
  const { result } = await writeDatabase((db) => {
    const existing = findByUrl(db.hackathons, input.url);
    if (existing) return { duplicate: true as const, hackathon: existing };
    const now = new Date().toISOString();
    const hackathon: Hackathon = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      lastRemindedAt: "",
    };
    db.hackathons.push(hackathon);
    return { duplicate: false as const, hackathon, who: whoIn(db, actor) };
  });
  if (!result.duplicate) await record(result.hackathon.id, diffHackathon(null, result.hackathon, result.who));
  return result;
}

export async function updateHackathon(id: string, patch: Partial<HackathonInput>) {
  const actor = await requestActor();
  const seen: { before?: Hackathon; who: Who } = { who: { actor: "", device: "" } };
  const { result } = await writeDatabase((db) => {
    const h = db.hackathons.find((item) => item.id === id);
    if (!h) return { error: "Hackathon not found.", status: 404 } as const;
    seen.before = structuredClone(h);
    seen.who = whoIn(db, actor);
    const startAt = patch.startAt ?? h.startAt;
    const endAt = patch.endAt ?? h.endAt;
    if (startAt && Date.parse(startAt) > Date.parse(endAt))
      return { error: "The start must be before the end.", status: 400 } as const;
    const registerBy = patch.registerBy ?? h.registerBy ?? "";
    if (registerBy && Date.parse(registerBy) > Date.parse(endAt))
      return { error: "Registration must close before the hackathon ends.", status: 400 } as const;
    const deadlineMoved = patch.endAt && patch.endAt !== h.endAt;
    const oldImage = h.notesImage ?? "";
    const removedImage = patch.notesImage !== undefined && patch.notesImage !== oldImage ? oldImage : "";
    Object.assign(h, patch, { updatedAt: new Date().toISOString() });
    if (deadlineMoved || patch.remindEveryDays !== undefined) h.lastRemindedAt = "";
    // "Mark submitted" and the submission stage say the same thing.
    if (patch.status === "submitted" && !isSubmitted(h.submission)) h.submission = "submitted";
    if (patch.status === "not_submitted" && isSubmitted(h.submission)) delete h.submission;
    return { hackathon: h, removedImage } as const;
  });
  if ("hackathon" in result && seen.before) await record(id, diffHackathon(seen.before, result.hackathon as Hackathon, seen.who));
  // Delete after the write commits: `change` may run more than once.
  if ("removedImage" in result && result.removedImage) await dropImage(result.removedImage);
  return result;
}

/** Saves the drag-and-drop order: each listed id gets its index as its position. */
export async function reorderHackathons(ids: string[]) {
  const { result } = await writeDatabase((db) => {
    const index = new Map(ids.map((id, i) => [id, i]));
    let changed = 0;
    for (const h of db.hackathons) {
      const position = index.get(h.id);
      if (position === undefined || h.position === position) continue;
      h.position = position;
      changed++;
    }
    return changed;
  });
  return result;
}

type Failure = { error: string; status: number };
const fail = (error: string, status = 400): Failure => ({ error, status });

type Who = { actor: string; device: string };
/** The request's sender, by their team name at the time of the write. */
function whoIn(db: Database, { memberId, device }: Actor): Who {
  return { actor: (memberId && db.team.find((m) => m.id === memberId)?.name) || "", device };
}

/** Appends to a hackathon's history. A failure here must not undo or fail the change itself. */
async function record(id: string, events: HistoryEvent[], restoredId?: string) {
  if (!events.length) return;
  for (const e of events) if (restoredId && e.entityId === restoredId && e.kind === "created") e.kind = "restored";
  await updateDoc<HistoryDoc>(historyDocName(id), emptyHistory, (doc) => {
    doc.events = [...(doc.events ?? []), ...events].slice(-MAX_EVENTS);
  }).catch((error) => console.warn(`Could not save history for ${id}:`, error));
}

export async function readHistory(id: string) {
  return (await readDoc<HistoryDoc>(historyDocName(id), emptyHistory)).events ?? [];
}

/**
 * Changes one hackathon inside a revision-checked write, so two people editing
 * different steps or links at once both keep their change. `change` may run more than once.
 * Every change is written to the hackathon's history with the sender's name.
 */
async function changeHackathon(id: string, change: (h: Hackathon, who: Who, db: Database) => Failure | void, options: { restored?: string } = {}) {
  const actor = await requestActor();
  const seen: { before?: Hackathon; who: Who } = { who: { actor: "", device: "" } };
  const { result } = await writeDatabase((db) => {
    const h = db.hackathons.find((item) => item.id === id);
    if (!h) return fail("Hackathon not found.", 404);
    seen.before = structuredClone(h);
    seen.who = whoIn(db, actor);
    const failed = change(h, seen.who, db);
    if (failed) return failed;
    h.updatedAt = new Date().toISOString();
    return { hackathon: h };
  });
  if ("hackathon" in result && seen.before) await record(id, diffHackathon(seen.before, result.hackathon, seen.who), options.restored);
  return result;
}

/** Adds steps at the end of their stages. `onlyIfEmpty` refuses when the hackathon already has steps (the starter set). */
export function addSteps(id: string, items: Pick<Step, "title" | "stage" | "owner">[], { onlyIfEmpty = false } = {}) {
  return changeHackathon(id, (h) => {
    const steps = (h.steps ??= []);
    if (onlyIfEmpty && steps.length) return fail("This hackathon already has steps.", 409);
    if (steps.length + items.length > MAX_STEPS) return fail(`A hackathon can have up to ${MAX_STEPS} steps.`);
    const now = new Date().toISOString();
    for (const item of items)
      steps.push({ id: crypto.randomUUID(), title: item.title, stage: item.stage, done: false, createdAt: now, doneAt: "", ...(item.owner ? { owner: item.owner } : {}) });
  });
}

export function updateStep(id: string, stepId: string, patch: Partial<StepInput>) {
  return changeHackathon(id, (h) => {
    const step = h.steps?.find((s) => s.id === stepId);
    if (!step) return fail("Step not found. Someone may have deleted it.", 404);
    if (patch.done !== undefined && patch.done !== step.done) step.doneAt = patch.done ? new Date().toISOString() : "";
    const movedStage = patch.stage !== undefined && patch.stage !== step.stage;
    Object.assign(step, patch);
    // A step moved to another stage goes to the end of it.
    if (movedStage) h.steps = [...h.steps!.filter((s) => s !== step), step];
  });
}

/**
 * Saves the order set by dragging: each stage lists its step ids, top first, and a
 * step listed under another stage moves there. Steps someone added meanwhile keep
 * their place at the end of their stage; ids that no longer exist are skipped.
 */
export function reorderSteps(id: string, order: Partial<Record<StageId, string[]>>) {
  return changeHackathon(id, (h) => {
    const steps = h.steps ?? [];
    const byId = new Map(steps.map((s) => [s.id, s]));
    const listed = new Set(Object.values(order).flat());
    const placed = new Set<string>();
    const next: Step[] = [];
    for (const stage of STAGES) {
      for (const stepId of order[stage.id] ?? []) {
        const step = byId.get(stepId);
        if (!step || placed.has(stepId)) continue;
        step.stage = stage.id;
        placed.add(stepId);
        next.push(step);
      }
      next.push(...steps.filter((s) => !listed.has(s.id) && s.stage === stage.id));
    }
    h.steps = next;
  });
}

export function deleteStep(id: string, stepId: string) {
  return changeHackathon(id, (h) => {
    if (!h.steps?.some((s) => s.id === stepId)) return fail("Step not found. Someone may have deleted it.", 404);
    h.steps = h.steps.filter((s) => s.id !== stepId);
  });
}

const sameUrl = (a: string, b: string) => a.trim().replace(/\/+$/, "").toLowerCase() === b.trim().replace(/\/+$/, "").toLowerCase();

export function addLink(id: string, input: LinkInput) {
  return changeHackathon(id, (h) => {
    const links = (h.links ??= []);
    if (links.length >= MAX_LINKS) return fail(`A hackathon can have up to ${MAX_LINKS} links.`);
    const existing = links.find((l) => sameUrl(l.url, input.url));
    if (existing) return fail(`That link is already saved${existing.label ? ` as “${existing.label}”` : ""}.`, 409);
    links.push({ id: crypto.randomUUID(), kind: input.kind, url: input.url, label: input.label, createdAt: new Date().toISOString() });
  });
}

export function updateLink(id: string, linkId: string, patch: Partial<LinkInput>) {
  return changeHackathon(id, (h) => {
    const link = h.links?.find((l) => l.id === linkId);
    if (!link) return fail("Link not found. Someone may have deleted it.", 404);
    if (patch.url && h.links!.some((l) => l.id !== linkId && sameUrl(l.url, patch.url!))) return fail("That link is already saved.", 409);
    Object.assign(link, patch);
  });
}

export function deleteLink(id: string, linkId: string) {
  return changeHackathon(id, (h) => {
    if (!h.links?.some((l) => l.id === linkId)) return fail("Link not found. Someone may have deleted it.", 404);
    h.links = h.links.filter((l) => l.id !== linkId);
  });
}

/** Adds a ticket with the next number. Returns it, or a failure when the hackathon is full. */
function pushTicket(h: Hackathon, input: TicketInput, extra: Partial<Ticket> = {}): Ticket | Failure {
  const tickets = (h.tickets ??= []);
  if (tickets.length >= MAX_TICKETS) return fail(`A hackathon can have up to ${MAX_TICKETS} tickets.`);
  const number = Math.max(h.ticketSeq ?? 0, ...tickets.map((t) => t.number)) + 1;
  h.ticketSeq = number;
  const now = new Date().toISOString();
  const ticket: Ticket = { ...input, ...extra, id: crypto.randomUUID(), number, createdAt: now, updatedAt: now, doneAt: input.status === "done" ? now : "" };
  tickets.push(ticket);
  return ticket;
}
const failed = (x: unknown): x is Failure => Boolean(x && typeof x === "object" && "error" in x);

export function addTicket(id: string, input: TicketInput) {
  return changeHackathon(id, (h) => {
    const added = pushTicket(h, input);
    if (failed(added)) return added;
  });
}

export function updateTicket(id: string, ticketId: string, patch: Partial<TicketInput>) {
  return changeHackathon(id, (h) => {
    const ticket = h.tickets?.find((t) => t.id === ticketId);
    if (!ticket) return fail("Ticket not found. Someone may have deleted it.", 404);
    const now = new Date().toISOString();
    if (patch.status && patch.status !== ticket.status) ticket.doneAt = patch.status === "done" ? now : "";
    // A priority set by hand starts a fresh round of votes.
    if (patch.priority && patch.priority !== ticket.priority) {
      delete ticket.votes;
      delete ticket.voteMove;
    }
    Object.assign(ticket, patch, { updatedAt: now });
  });
}

/** One device's vote on an open ticket; enough votes move its priority (see applyVote). */
export function voteTicket(id: string, ticketId: string, vote: { voter: string; value: Vote | 0; name: string }) {
  return changeHackathon(id, (h) => {
    const index = h.tickets?.findIndex((t) => t.id === ticketId) ?? -1;
    if (index < 0) return fail("Ticket not found. Someone may have deleted it.", 404);
    const ticket = h.tickets![index];
    if (ticket.status === "done") return fail("This ticket is done, so it can't be voted on. Reopen it first.", 409);
    h.tickets![index] = applyVote(ticket, vote.voter, vote.value, vote.name, new Date().toISOString());
  });
}

export function deleteTicket(id: string, ticketId: string) {
  return changeHackathon(id, (h) => {
    if (!h.tickets?.some((t) => t.id === ticketId)) return fail("Ticket not found. Someone may have deleted it.", 404);
    h.tickets = h.tickets.filter((t) => t.id !== ticketId);
  });
}

export async function deleteHackathon(id: string) {
  const actor = await requestActor();
  const { result } = await writeDatabase((db) => {
    const found = db.hackathons.find((h) => h.id === id);
    db.hackathons = db.hackathons.filter((h) => h.id !== id);
    return { found, who: whoIn(db, actor) };
  });
  const removed = result.found;
  if (removed) await record(id, diffHackathon(removed, null, result.who));
  if (removed?.notesImage) await dropImage(removed.notesImage);
  return Boolean(removed);
}

/* ---------- History: put back something deleted ---------- */

export async function restoreFromHistory(id: string, eventId: string) {
  const event = (await readHistory(id)).find((e) => e.id === eventId);
  if (!event) return fail("That change is no longer in the history.", 404);
  const collection = collectionOf(event.entity);
  if (event.kind !== "deleted" || !event.snapshot || !collection) return fail("Only deleted steps, tickets, links, check-ins and prize tracks can be put back.", 400);
  const item = event.snapshot as { id: string };
  return changeHackathon(
    id,
    (h) => {
      const list = ((h as unknown as Record<string, { id: string }[] | undefined>)[collection] ??= []);
      if (list.some((x) => x.id === item.id)) return fail("It is already back.", 409);
      list.push(structuredClone(item));
      if (collection === "tickets") h.ticketSeq = Math.max(h.ticketSeq ?? 0, (item as unknown as Ticket).number);
    },
    { restored: item.id },
  );
}

/* ---------- Team ---------- */

export async function addMember(name: string) {
  const { result } = await writeDatabase((db) => {
    const existing = db.team.find((m) => sameName(m.name, name));
    if (existing) return { member: existing, existed: true };
    if (db.team.length >= MAX_MEMBERS) return fail(`The team can have up to ${MAX_MEMBERS} people.`);
    const member: Member = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
    db.team.push(member);
    return { member, existed: false };
  });
  return result;
}

/** Renames a person everywhere they are named: tickets, steps, captain, tracks, submitter, payout. */
export async function renameMember(memberId: string, name: string) {
  return updateMember(memberId, { name });
}

/** Changes a person's name (everywhere it appears) or reminder email. */
export async function updateMember(memberId: string, patch: { name?: string; email?: string }) {
  const { result } = await writeDatabase((db) => {
    const member = db.team.find((m) => m.id === memberId);
    if (!member) return fail("That person is not on the team any more.", 404);
    if (patch.email !== undefined) {
      if (patch.email) member.email = patch.email;
      else delete member.email;
    }
    if (patch.name === undefined || patch.name === member.name) return { member };
    const name = patch.name;
    if (db.team.some((m) => m.id !== memberId && sameName(m.name, name))) return fail(`${name} is already on the team.`, 409);
    const old = member.name;
    const swap = (v: string | undefined) => (v && sameName(v, old) ? name : v);
    member.name = name;
    for (const h of db.hackathons) {
      if (h.captain) h.captain = swap(h.captain);
      for (const s of h.steps ?? []) if (s.owner) s.owner = swap(s.owner);
      for (const t of h.tickets ?? []) t.assignee = swap(t.assignee) ?? "";
      for (const t of h.tracks ?? []) t.owner = swap(t.owner) ?? "";
      if (h.rules) h.rules.submitter = swap(h.rules.submitter) ?? "";
      if (h.payout) {
        h.payout.representative = swap(h.payout.representative) ?? "";
        for (const s of h.payout.split) s.member = swap(s.member) ?? "";
      }
    }
    return { member };
  });
  return result;
}

/** Takes a person off the list. Their name stays on past work. */
export async function removeMember(memberId: string) {
  const { result } = await writeDatabase((db) => {
    if (!db.team.some((m) => m.id === memberId)) return fail("That person is not on the team any more.", 404);
    db.team = db.team.filter((m) => m.id !== memberId);
    return { ok: true };
  });
  return result;
}

/* ---------- Captain, submission, rules, results ---------- */

export interface FieldsPatch {
  captain?: string;
  submission?: SubmissionStage | "";
  placeholderVideo?: boolean;
  rules?: Partial<Rules>;
  outcome?: Outcome;
  payout?: Omit<Payout, "stageAt" | "announcedAt" | "reminded">;
  retro?: { wentWell: string; improve: string };
}

export function updateFields(id: string, patch: FieldsPatch) {
  return changeHackathon(id, (h, who) => {
    const now = new Date().toISOString();
    if (patch.captain !== undefined) {
      if (patch.captain) h.captain = patch.captain;
      else delete h.captain;
    }
    if (patch.submission !== undefined) {
      if (patch.submission) h.submission = patch.submission;
      else delete h.submission;
      h.status = isSubmitted(patch.submission) ? "submitted" : "not_submitted";
    }
    if (patch.placeholderVideo !== undefined) {
      if (patch.placeholderVideo) h.placeholderVideo = true;
      else delete h.placeholderVideo;
    }
    if (patch.rules) h.rules = { ...emptyRules(), ...h.rules, ...patch.rules };
    if (patch.outcome) h.outcome = patch.outcome;
    if (patch.payout) {
      const before = h.payout;
      const stageAt = { ...before?.stageAt };
      if (!before || before.stage !== patch.payout.stage) stageAt[patch.payout.stage] = now;
      h.payout = { ...patch.payout, stageAt, announcedAt: before?.announcedAt || now, reminded: before?.reminded ?? [] };
    }
    if (patch.retro) h.retro = { ...patch.retro, at: now, by: who.actor };
  });
}

/** Fills in what Claude read from the rules page: only empty fields, and only tracks not listed yet. */
export function applyExtractedRules(id: string, found: { rules: Partial<Rules>; tracks: TrackInput[] }) {
  return changeHackathon(id, (h) => {
    const current: Rules = { ...emptyRules(), ...h.rules };
    const next = { ...current };
    for (const [key, value] of Object.entries(found.rules) as [keyof Rules, Rules[keyof Rules]][]) {
      const empty = Array.isArray(current[key]) ? (current[key] as unknown[]).length === 0 : !current[key];
      if (empty && value !== undefined) (next as Record<string, unknown>)[key] = value;
    }
    next.extractedAt = new Date().toISOString();
    h.rules = next;
    const tracks = (h.tracks ??= []);
    for (const t of found.tracks) {
      if (tracks.length >= MAX_TRACKS) break;
      if (tracks.some((x) => sameName(x.name, t.name))) continue;
      tracks.push({ ...t, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
    }
  });
}

/** Adds the submission checklist to the Submission stage, skipping items already there. Owned by the captain. */
export function addChecklist(id: string) {
  return changeHackathon(id, (h) => {
    const steps = (h.steps ??= []);
    const have = new Set(steps.map((s) => s.title.trim().toLowerCase()));
    const items = submissionChecklist(h).filter((t) => !have.has(t.toLowerCase()));
    if (!items.length) return fail("The checklist is already in the Submission stage.", 409);
    if (steps.length + items.length > MAX_STEPS) return fail(`A hackathon can have up to ${MAX_STEPS} steps.`);
    const now = new Date().toISOString();
    for (const title of items)
      steps.push({ id: crypto.randomUUID(), title, stage: "submit", done: false, createdAt: now, doneAt: "", ...(h.captain ? { owner: h.captain } : {}) });
  });
}

export function markCheckpoint(id: string, checkpoint: string, done: boolean) {
  return changeHackathon(id, (h, who) => {
    if (!isCheckpointId(checkpoint)) return fail("Unknown checkpoint.", 404);
    const marks = (h.checkpoints ??= {});
    if (done) marks[checkpoint] = { doneAt: new Date().toISOString(), by: who.actor };
    else delete marks[checkpoint];
  });
}

/* ---------- Check-ins ---------- */

export function addCheckin(id: string, input: Pick<Checkin, "health" | "blockers" | "help" | "note">) {
  return changeHackathon(id, (h, who) => {
    if (!who.actor) return fail("Pick who you are first, so the check-in carries your name.", 400);
    const list = (h.checkins ??= []);
    list.push({ ...input, id: crypto.randomUUID(), at: new Date().toISOString(), by: who.actor });
    if (list.length > MAX_CHECKINS) h.checkins = list.slice(-MAX_CHECKINS);
  });
}

/* ---------- Prize tracks ---------- */

export function addTrack(id: string, input: TrackInput) {
  return changeHackathon(id, (h) => {
    const tracks = (h.tracks ??= []);
    if (tracks.length >= MAX_TRACKS) return fail(`A hackathon can have up to ${MAX_TRACKS} prize tracks.`);
    if (tracks.some((t) => sameName(t.name, input.name))) return fail(`“${input.name}” is already listed.`, 409);
    tracks.push({ ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  });
}

export function updateTrack(id: string, trackId: string, patch: Partial<TrackInput>) {
  return changeHackathon(id, (h) => {
    const track = h.tracks?.find((t) => t.id === trackId);
    if (!track) return fail("Prize track not found. Someone may have deleted it.", 404);
    Object.assign(track, patch);
  });
}

export function deleteTrack(id: string, trackId: string) {
  return changeHackathon(id, (h) => {
    if (!h.tracks?.some((t) => t.id === trackId)) return fail("Prize track not found. Someone may have deleted it.", 404);
    h.tracks = h.tracks.filter((t) => t.id !== trackId);
  });
}

/** Turns a targeted track's requirements into tickets for its owner. Tickets already made are not made again. */
export function makeTrackTickets(id: string, trackId: string) {
  return changeHackathon(id, (h) => {
    const track = h.tracks?.find((t) => t.id === trackId);
    if (!track) return fail("Prize track not found. Someone may have deleted it.", 404);
    const alive = new Set((h.tickets ?? []).map((t) => t.id));
    if ((track.ticketIds ?? []).some((t) => alive.has(t))) return fail("This track's tickets are already on the board.", 409);
    const base = { status: "todo", priority: "high", assignee: track.owner, dueAt: "" } as const;
    const made = [
      pushTicket(h, { ...base, title: `${track.name}: meet the requirements`, details: track.requirements || `Read what the ${track.sponsor || "track"} asks for and build it in.` }),
      pushTicket(h, { ...base, title: `${track.name}: write “how we used ${track.sponsor || "it"}”`, details: "One paragraph for the submission form, with where it shows in the demo." }),
    ];
    const bad = made.find(failed);
    if (bad) return bad;
    track.ticketIds = made.map((t) => (t as Ticket).id);
  });
}

/* ---------- Links ---------- */

export function saveLinkChecks(id: string, checks: Record<string, LinkCheck>) {
  return changeHackathon(id, (h) => {
    for (const link of h.links ?? []) if (checks[link.id]) link.check = checks[link.id];
  });
}

/* ---------- Retro ---------- */

/** A retro action item becomes a ticket. At most three per hackathon: fewer actions get done. */
export function addRetroAction(id: string, input: Pick<TicketInput, "title" | "assignee" | "dueAt">) {
  return changeHackathon(id, (h) => {
    const count = (h.tickets ?? []).filter((t) => t.origin === "retro").length;
    if (count >= MAX_RETRO_ACTIONS) return fail(`A retro keeps at most ${MAX_RETRO_ACTIONS} action items. Finish or delete one first.`, 409);
    const added = pushTicket(h, { ...input, details: "From the retro.", status: "todo", priority: "normal" }, { origin: "retro" });
    if (failed(added)) return added;
  });
}

/** Cron: remember that a payout reminder went out, so it is not sent again. */
export async function markPayoutReminded(ids: Map<string, number>) {
  if (!ids.size) return;
  await writeDatabase((db) => {
    for (const h of db.hackathons) {
      const day = ids.get(h.id);
      if (day && h.payout) h.payout.reminded = [...new Set([...(h.payout.reminded ?? []), day])];
    }
  });
}

export async function saveSubscription(sub: Omit<PushSubscriptionRecord, "createdAt">) {
  await writeDatabase((db) => {
    db.subscriptions = db.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
    db.subscriptions.push({ ...sub, createdAt: new Date().toISOString() });
  });
}

export async function removeSubscriptions(endpoints: string[]) {
  if (!endpoints.length) return;
  const gone = new Set(endpoints);
  await writeDatabase((db) => {
    db.subscriptions = db.subscriptions.filter((s) => !gone.has(s.endpoint));
  });
}

/** Pictures live in their own documents so the shared database stays small. */
export async function saveImage(type: ImageType, bytes: Uint8Array) {
  const id = crypto.randomUUID();
  const image: StoredImage = { type, data: Buffer.from(bytes).toString("base64"), createdAt: new Date().toISOString() };
  await createDoc(imageDocName(id), image);
  return id;
}

export const readImage = (id: string) => readDoc<StoredImage | null>(imageDocName(id), () => null);

export const deleteImage = (id: string) => deleteDoc(imageDocName(id));

/** Cleanup after a committed change. A leftover picture is harmless, so a failure must not fail the request. */
async function dropImage(id: string) {
  await deleteImage(id).catch((error) => console.warn(`Could not delete image ${id}:`, error));
}

export async function imageInUse(id: string) {
  return (await listHackathons()).some((h) => h.notesImage === id);
}
