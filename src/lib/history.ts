/**
 * Change history: who changed what in a hackathon, when, and the old and new value.
 * Kept in its own document per hackathon, so the shared one does not grow with it.
 */
import type { Hackathon } from "./model.ts";
import { voteScore, type Ticket } from "./tickets.ts";

export type Entity = "hackathon" | "step" | "ticket" | "link" | "checkin" | "track";
export type EventKind = "created" | "updated" | "deleted" | "restored" | "voted";

export interface Change {
  field: string;
  from: string;
  to: string;
}

export interface HistoryEvent {
  id: string;
  at: string;
  /** The team member's name at the time. Empty when the device had not picked one. */
  actor: string;
  device: string;
  entity: Entity;
  entityId: string;
  /** What it was called at the time: a step's title, "#3 Fix login", a link's name. */
  label: string;
  kind: EventKind;
  changes: Change[];
  /** The deleted item, so it can be put back. */
  snapshot?: unknown;
}

export interface HistoryDoc {
  events: HistoryEvent[];
}

export const MAX_EVENTS = 1500;
export const historyDocName = (hackathonId: string) => `history-${hackathonId}`;
export const emptyHistory = (): HistoryDoc => ({ events: [] });

/** The hackathon lists whose items get their own history entries, and what each item is. */
export const COLLECTIONS = {
  steps: "step",
  tickets: "ticket",
  links: "link",
  checkins: "checkin",
  tracks: "track",
} as const satisfies Record<string, Entity>;
export type Collection = keyof typeof COLLECTIONS;
export const collectionOf = (entity: Entity) => (Object.keys(COLLECTIONS) as Collection[]).find((c) => COLLECTIONS[c] === entity);

/** Bookkeeping fields: they change on their own and say nothing about what someone did. */
const SKIP_NESTED = new Set(["at", "by", "stageAt", "announcedAt", "reminded", "extractedAt"]);
const SKIP_TOP = new Set(["id", "createdAt", "updatedAt", "lastRemindedAt", "position", "ticketSeq", ...Object.keys(COLLECTIONS)]);
const SKIP_ITEM = new Set(["id", "createdAt", "updatedAt", "doneAt", "voteMove", "check", "number", "at", "ticketIds"]);

type Item = Record<string, unknown> & { id: string };

export function short(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") return value.length > 140 ? `${value.slice(0, 139)}…` : value;
  if (typeof value === "number") return String(value);
  const text = JSON.stringify(value);
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

function itemLabel(entity: Entity, item: Item) {
  switch (entity) {
    case "ticket":
      return `#${item.number} ${item.title}`;
    case "link":
      return String(item.label || item.url || "Link");
    case "checkin":
      return `Check-in by ${item.by || "someone"}`;
    default:
      return String(item.title ?? item.name ?? "");
  }
}

/** Field-by-field changes between two records. Objects one level down are compared key by key. */
function fieldChanges(before: Record<string, unknown>, after: Record<string, unknown>, skip: Set<string>): Change[] {
  const out: Change[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (skip.has(key) || same(before[key], after[key])) continue;
    const a = before[key], b = after[key];
    const nested = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
    if ((nested(a) || a === undefined) && (nested(b) || b === undefined) && (nested(a) || nested(b))) {
      const ao = (a ?? {}) as Record<string, unknown>, bo = (b ?? {}) as Record<string, unknown>;
      // Checkpoints read as "done by …"; other records field by field.
      const show = (v: unknown) => (key === "checkpoints" ? (v ? `done${(v as { by?: string }).by ? ` by ${(v as { by: string }).by}` : ""}` : "") : short(v));
      for (const sub of new Set([...Object.keys(ao), ...Object.keys(bo)]))
        if (!SKIP_NESTED.has(sub) && !same(ao[sub], bo[sub])) out.push({ field: `${key}.${sub}`, from: show(ao[sub]), to: show(bo[sub]) });
    } else out.push({ field: key, from: short(a), to: short(b) });
  }
  return out;
}

/**
 * What one write changed, as history entries. Reordering alone is left out (it would flood
 * the list); a vote becomes one "voted" entry with the score before and after.
 */
export function diffHackathon(
  before: Hackathon | null,
  after: Hackathon | null,
  who: { actor: string; device: string },
  at = new Date().toISOString(),
): HistoryEvent[] {
  const base = { at, actor: who.actor, device: who.device };
  const event = (e: Omit<HistoryEvent, "id" | "at" | "actor" | "device">): HistoryEvent => ({ id: crypto.randomUUID(), ...base, ...e });
  const h = (after ?? before)!;
  if (!before) return [event({ entity: "hackathon", entityId: h.id, label: h.name, kind: "created", changes: [] })];
  if (!after) return [event({ entity: "hackathon", entityId: h.id, label: h.name, kind: "deleted", changes: [], snapshot: before })];

  const out: HistoryEvent[] = [];
  const top = fieldChanges(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, SKIP_TOP);
  if (top.length) out.push(event({ entity: "hackathon", entityId: h.id, label: after.name, kind: "updated", changes: top }));

  for (const collection of Object.keys(COLLECTIONS) as Collection[]) {
    const entity = COLLECTIONS[collection];
    const was = new Map(((before[collection] ?? []) as unknown as Item[]).map((x) => [x.id, x]));
    const now = new Map(((after[collection] ?? []) as unknown as Item[]).map((x) => [x.id, x]));
    for (const [id, item] of now) {
      const old = was.get(id);
      if (!old) {
        out.push(event({ entity, entityId: id, label: itemLabel(entity, item), kind: "created", changes: [] }));
        continue;
      }
      if (entity === "ticket" && !same(old.votes, item.votes)) {
        const changes: Change[] = [{ field: "score", from: String(voteScore(old as unknown as Ticket)), to: String(voteScore(item as unknown as Ticket)) }];
        if (old.priority !== item.priority) changes.push({ field: "priority", from: short(old.priority), to: short(item.priority) });
        out.push(event({ entity, entityId: id, label: itemLabel(entity, item), kind: "voted", changes }));
      }
      const changes = fieldChanges(old, item, new Set([...SKIP_ITEM, "votes", ...(entity === "ticket" && !same(old.votes, item.votes) ? ["priority"] : [])]));
      if (changes.length) out.push(event({ entity, entityId: id, label: itemLabel(entity, item), kind: "updated", changes }));
    }
    for (const [id, item] of was)
      if (!now.has(id)) out.push(event({ entity, entityId: id, label: itemLabel(entity, item), kind: "deleted", changes: [], snapshot: item }));
  }
  return out;
}

/**
 * Newest first, for reading. A run of changes by one person to one item within 10 minutes
 * shows as one; items of one kind added in one go (a checklist, a starter set) show as one.
 */
export function collapse(events: HistoryEvent[]) {
  const out: (HistoryEvent & { count: number; labels: string[] })[] = [];
  for (const e of [...events].reverse()) {
    const last = out[out.length - 1];
    if (last && e.kind === "created" && last.kind === "created" && last.entity === e.entity && last.actor === e.actor && last.at === e.at) {
      last.labels.push(e.label);
      last.count++;
      continue;
    }
    if (
      last &&
      e.kind === "updated" &&
      last.kind === "updated" &&
      last.entityId === e.entityId &&
      last.actor === e.actor &&
      Date.parse(last.at) - Date.parse(e.at) < 10 * 60_000
    ) {
      // `last` is newer: keep its "to" values, take the older "from" values.
      const fields = new Map(last.changes.map((c) => [c.field, c]));
      for (const c of e.changes) {
        const newer = fields.get(c.field);
        fields.set(c.field, newer ? { ...newer, from: c.from } : c);
      }
      last.changes = [...fields.values()].filter((c) => c.from !== c.to);
      last.count++;
      continue;
    }
    out.push({ ...e, changes: [...e.changes], count: 1, labels: [e.label] });
  }
  return out;
}
