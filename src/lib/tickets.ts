/** Tickets: numbered pieces of work in a hackathon's project that anyone can pick up. */

export const TICKET_STATUSES = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number]["id"];

export const PRIORITIES = [
  { id: "high", label: "High" },
  { id: "normal", label: "Normal" },
  { id: "low", label: "Low" },
] as const;
export type Priority = (typeof PRIORITIES)[number]["id"];

export interface Ticket {
  id: string;
  /** #1, #2… within its hackathon. Never reused. */
  number: number;
  title: string;
  details: string;
  status: TicketStatus;
  priority: Priority;
  /** Who is on it. Empty: nobody yet, anyone can take it. */
  assignee: string;
  /** ISO timestamp. Empty when there is no due date. */
  dueAt: string;
  createdAt: string;
  updatedAt: string;
  /** When it was moved to Done. Empty otherwise. */
  doneAt: string;
  /** Up and down votes, one per device (keyed by the device's id). Cleared when the priority changes. */
  votes?: Record<string, TicketVote>;
  /** The last time votes moved the priority. Cleared when someone sets the priority by hand. */
  voteMove?: { from: Priority; to: Priority; at: string };
  /** Made from a retro action item: it comes back at the next hackathon's kickoff until done. */
  origin?: "retro";
}

export type Vote = 1 | -1;
export interface TicketVote {
  value: Vote;
  /** The name the device had when it voted. Empty when it had none. */
  name: string;
  at: string;
}

/** How far the score has to go, up or down, to move a ticket one priority level. */
export const VOTES_TO_MOVE = 3;
const LEVELS: Priority[] = ["low", "normal", "high"];

export const voteScore = (t: Pick<Ticket, "votes">) => Object.values(t.votes ?? {}).reduce((sum, v) => sum + v.value, 0);

/**
 * Records one device's vote (0 takes it back). When the score reaches +VOTES_TO_MOVE the ticket
 * moves up a level, at -VOTES_TO_MOVE down a level, and its votes start again from zero.
 * At High (or Low) the score keeps counting and only changes the order.
 */
export function applyVote(ticket: Ticket, voter: string, value: Vote | 0, name: string, now: string): Ticket {
  const votes = { ...ticket.votes };
  if (value === 0) delete votes[voter];
  else votes[voter] = { value, name, at: now };
  const next: Ticket = { ...ticket, votes, updatedAt: now };
  const score = voteScore(next);
  const level = LEVELS.indexOf(ticket.priority);
  const to = score >= VOTES_TO_MOVE ? LEVELS[level + 1] : score <= -VOTES_TO_MOVE ? LEVELS[level - 1] : undefined;
  if (to) Object.assign(next, { priority: to, votes: {}, voteMove: { from: ticket.priority, to, at: now } });
  return next;
}

export function parseVoteInput(body: unknown): { ok: true; value: { voter: string; value: Vote | 0; name: string } } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const voter = str(b.voter, 64);
  if (!voter) return { ok: false, error: "Missing the device that votes." };
  if (b.value !== 1 && b.value !== -1 && b.value !== 0) return { ok: false, error: "A vote is 1 (up), -1 (down) or 0 (take it back)." };
  return { ok: true, value: { voter, value: b.value, name: str(b.name, 80) } };
}

export const MAX_TICKETS = 500;

export const isTicketStatus = (v: unknown): v is TicketStatus => TICKET_STATUSES.some((s) => s.id === v);
export const isPriority = (v: unknown): v is Priority => PRIORITIES.some((p) => p.id === v);
export const statusLabel = (s: TicketStatus) => TICKET_STATUSES.find((x) => x.id === s)!.label;
export const priorityLabel = (p: Priority) => PRIORITIES.find((x) => x.id === p)!.label;

const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };
const time = (iso: string) => (iso ? Date.parse(iso) : Infinity);

/**
 * How urgent a due date makes a ticket: 3 overdue, 2 due within a day, 1 within three days.
 * Deadlines come before votes: work with a due date cannot wait for a popularity contest.
 */
export function urgency(t: Pick<Ticket, "dueAt" | "status">, now = Date.now()) {
  if (t.status === "done" || !t.dueAt) return 0;
  const left = Date.parse(t.dueAt) - now;
  return left < 0 ? 3 : left <= 86_400_000 ? 2 : left <= 3 * 86_400_000 ? 1 : 0;
}

/**
 * Rank inside one priority: urgency plus votes on a log scale (Reddit-style, so the first
 * few votes count most). A due date one level more urgent outweighs up to 9 net votes.
 */
export function ticketRank(t: Ticket, now = Date.now()) {
  const net = voteScore(t);
  return urgency(t, now) + Math.sign(net) * Math.log10(Math.abs(net) + 1);
}

/** Open work first by priority, then by rank (urgency and votes), due date, then oldest first. Done ones most recent first. */
export function sortTickets(list: Ticket[], now = Date.now()) {
  return [...list].sort((a, b) => {
    if ((a.status === "done") !== (b.status === "done")) return a.status === "done" ? 1 : -1;
    if (a.status === "done") return time(b.doneAt) - time(a.doneAt);
    return (
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      ticketRank(b, now) - ticketRank(a, now) ||
      time(a.dueAt) - time(b.dueAt) ||
      a.number - b.number
    );
  });
}

/** In progress and untouched for a day (events of a week or less) or two days (longer ones). */
export function isStale(t: Ticket, hackathonDays: number, now = Date.now()) {
  if (t.status !== "doing") return false;
  const limit = (hackathonDays > 7 ? 48 : 24) * 3_600_000;
  return now - time(t.updatedAt || t.createdAt) > limit;
}

export function ticketCounts(list: Ticket[] | undefined) {
  const out = { todo: 0, doing: 0, done: 0, open: 0, unassigned: 0 };
  for (const t of list ?? []) {
    out[t.status]++;
    if (t.status !== "done") {
      out.open++;
      if (!t.assignee) out.unassigned++;
    }
  }
  return out;
}

/** Same person whatever the capitals or spaces: "Aditya " and "aditya" match. */
export const samePerson = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type TicketInput = Pick<Ticket, "title" | "details" | "status" | "priority" | "assignee" | "dueAt">;

/** Validates a new ticket (title required, the rest defaults) or, with `partial`, a change to one. */
export function parseTicketInput(
  body: unknown,
  partial = false,
): { ok: true; value: Partial<TicketInput> } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const has = (k: string) => k in b && b[k] !== undefined;
  const value: Partial<TicketInput> = {};
  if (!partial || has("title")) {
    const title = str(b.title, 300);
    if (!title) return { ok: false, error: "Write what the ticket is about." };
    value.title = title;
  }
  if (!partial || has("details")) value.details = str(b.details, 4000);
  if (!partial || has("status")) {
    const status = b.status ?? "todo";
    if (!isTicketStatus(status)) return { ok: false, error: "Pick a status: to do, in progress or done." };
    value.status = status;
  }
  if (!partial || has("priority")) {
    const priority = b.priority ?? "normal";
    if (!isPriority(priority)) return { ok: false, error: "Pick a priority: high, normal or low." };
    value.priority = priority;
  }
  if (!partial || has("assignee")) value.assignee = str(b.assignee, 80);
  if (!partial || has("dueAt")) {
    const raw = str(b.dueAt, 64);
    if (raw && !Number.isFinite(Date.parse(raw))) return { ok: false, error: "The due date is not valid." };
    value.dueAt = raw ? new Date(raw).toISOString() : "";
  }
  if (partial && Object.keys(value).length === 0) return { ok: false, error: "Nothing to change." };
  return { ok: true, value };
}
