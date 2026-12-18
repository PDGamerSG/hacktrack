"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowBigDown, ArrowBigUp, CalendarClock, Check, Hand, Loader2, Pencil, Play, Plus, RotateCcw, Trash2, TrendingDown, TrendingUp, UserRound, X } from "lucide-react";
import { deviceId, formatDate, fromLocalInput, toLocalInput, useMounted } from "@/lib/client";
import { Linkify } from "./linkify";
import { PersonSelect, requestPick, useMyName } from "./team";
import {
  PRIORITIES,
  priorityLabel,
  samePerson,
  TICKET_STATUSES,
  voteScore,
  VOTES_TO_MOVE,
  type Priority,
  type Ticket,
  type TicketInput,
  type TicketStatus,
  type Vote,
} from "@/lib/tickets";

/** This device's id for votes, from first use. Empty during server render. */
const useDeviceId = () => useSyncExternalStore(subscribeDevice, readDevice, () => "");
function subscribeDevice(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}
function readDevice() {
  try {
    return deviceId();
  } catch {
    return "";
  }
}

export type VoteChange = { vote: Vote | 0; voter: string; name: string };

/** A change to one ticket, a vote, or "delete". Resolves to whether it was saved. */
export type TicketAct = (ticket: Ticket, change: Partial<TicketInput> | VoteChange | "delete") => Promise<boolean>;

export const isVote = (change: Partial<TicketInput> | VoteChange | "delete"): change is VoteChange => typeof change === "object" && "vote" in change;

const LEVELS: Priority[] = ["low", "normal", "high"];

/** Reddit-style arrows: up or down, click again to take the vote back. */
function VoteControl({ ticket, busy, act }: { ticket: Ticket; busy: boolean; act: TicketAct }) {
  const device = useDeviceId();
  const me = useMyName();
  const mine = device ? ticket.votes?.[device]?.value : undefined;
  const score = voteScore(ticket);
  const voters = Object.values(ticket.votes ?? {});
  const level = LEVELS.indexOf(ticket.priority);
  const toUp = level < 2 ? `${VOTES_TO_MOVE - score} more up to move it to ${priorityLabel(LEVELS[level + 1])}` : "Already High: votes only change the order";
  const toDown = level > 0 ? `${VOTES_TO_MOVE + score} more down to move it to ${priorityLabel(LEVELS[level - 1])}` : "Already Low: votes only change the order";
  const who = voters.length ? voters.map((v) => `${v.name || "Someone"} ${v.value > 0 ? "▲" : "▼"}`).join(", ") : "No votes yet";

  function vote(value: Vote) {
    const voter = deviceId();
    void act(ticket, { vote: mine === value ? 0 : value, voter, name: me });
  }

  return (
    <div className="ticket-vote" title={`${who}. ${toUp}. ${toDown}.`}>
      <button className={`vote-button up${mine === 1 ? " on" : ""}`} aria-label={mine === 1 ? "Take back your up vote" : "Vote up"} aria-pressed={mine === 1} disabled={busy} onClick={() => vote(1)}>
        <ArrowBigUp size={18} aria-hidden />
      </button>
      <span className={`vote-score${score > 0 ? " up" : score < 0 ? " down" : ""}`} aria-label={`Score ${score}`}>
        {score}
      </span>
      <button className={`vote-button down${mine === -1 ? " on" : ""}`} aria-label={mine === -1 ? "Take back your down vote" : "Vote down"} aria-pressed={mine === -1} disabled={busy} onClick={() => vote(-1)}>
        <ArrowBigDown size={18} aria-hidden />
      </button>
    </div>
  );
}

/** Who voted, by name: votes are public, so a push up or down has a face. */
function Voters({ ticket }: { ticket: Ticket }) {
  const votes = Object.values(ticket.votes ?? {});
  if (!votes.length) return null;
  const names = (value: Vote) =>
    votes
      .filter((v) => v.value === value)
      .map((v) => v.name || "someone")
      .join(", ");
  const up = names(1), down = names(-1);
  return (
    <span className="tag voters">
      {up && <span>▲ {up}</span>}
      {down && <span>▼ {down}</span>}
    </span>
  );
}

const NEXT: Record<TicketStatus, { status: TicketStatus; label: string; icon: typeof Play }> = {
  todo: { status: "doing", label: "Start", icon: Play },
  doing: { status: "done", label: "Done", icon: Check },
  done: { status: "todo", label: "Reopen", icon: RotateCcw },
};

export function TicketCard({ ticket, busy, act, now, context, stale }: { ticket: Ticket; busy: boolean; act: TicketAct; now: number; context?: React.ReactNode; stale?: boolean }) {
  const me = useMyName();
  const mounted = useMounted();
  const [editing, setEditing] = useState(false);
  const mine = Boolean(me && ticket.assignee && samePerson(me, ticket.assignee));
  const next = NEXT[ticket.status];
  const NextIcon = next.icon;
  const overdue = mounted && ticket.status !== "done" && ticket.dueAt && Date.parse(ticket.dueAt) < now;

  function take() {
    if (!me) return requestPick();
    void act(ticket, { assignee: me, ...(ticket.status === "todo" ? { status: "doing" as const } : {}) });
  }

  if (editing)
    return (
      <li className="ticket editing">
        <TicketForm
          initial={ticket}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            const saved = await act(ticket, values);
            if (saved) setEditing(false);
            return saved;
          }}
        />
      </li>
    );

  return (
    <li className={`ticket status-${ticket.status} priority-${ticket.priority}${ticket.status !== "done" ? " votable" : ""}`} aria-busy={busy}>
      {ticket.status !== "done" && <VoteControl ticket={ticket} busy={busy} act={act} />}
      <div className="ticket-body">
      {context}
      <div className="ticket-head">
        <span className="ticket-number">#{ticket.number}</span>
        <p className="ticket-title">{ticket.title}</p>
      </div>
      {ticket.details && <p className="ticket-details"><Linkify text={ticket.details} /></p>}
      <div className="meta">
        {ticket.priority !== "normal" && <span className={`tag ${ticket.priority === "high" ? "missed" : "done"}`}>{ticket.priority === "high" ? "High priority" : "Low priority"}</span>}
        {ticket.voteMove?.to === ticket.priority && (
          <span className="tag vote-moved" title={`Votes moved it from ${priorityLabel(ticket.voteMove.from)} to ${priorityLabel(ticket.voteMove.to)}`}>
            {ticket.voteMove.to === "high" || (ticket.voteMove.to === "normal" && ticket.voteMove.from === "low") ? <TrendingUp size={12} aria-hidden /> : <TrendingDown size={12} aria-hidden />} Moved by votes
          </span>
        )}
        <span className={`tag ${ticket.assignee ? (mine ? "live" : "") : "warn"}`}>
          <UserRound size={12} aria-hidden /> {ticket.assignee ? (mine ? `${ticket.assignee} (you)` : ticket.assignee) : "Anyone"}
        </span>
        {ticket.status !== "done" && <Voters ticket={ticket} />}
        {ticket.origin === "retro" && <span className="tag later">From a retro</span>}
        {stale && (
          <span className="tag warn" title="In progress with no change for a while. Still on it? Update it, or let it go.">
            Stale
          </span>
        )}
        {ticket.dueAt && (
          <span className={`tag ${overdue ? "missed" : "done"}`}>
            <CalendarClock size={12} aria-hidden /> {mounted ? `${overdue ? "Overdue · " : "Due "}${formatDate(ticket.dueAt)}` : "Due"}
          </span>
        )}
      </div>
      <div className="ticket-actions">
        <button className={`button small ${ticket.status === "doing" ? "success" : "outline"}`} disabled={busy} onClick={() => act(ticket, { status: next.status })}>
          <NextIcon size={14} aria-hidden /> {next.label}
        </button>
        {ticket.status !== "done" && !mine && (
          <button className="button small ghost" disabled={busy} onClick={take} title={ticket.assignee ? `Take it over from ${ticket.assignee}` : "Put your name on it"}>
            <Hand size={14} aria-hidden /> {ticket.assignee ? "Take over" : "Take it"}
          </button>
        )}
        {ticket.status !== "done" && mine && (
          <button className="button small ghost" disabled={busy} onClick={() => act(ticket, { assignee: "" })} title="Leave it for anyone">
            <X size={14} aria-hidden /> Let go
          </button>
        )}
        <span className="ticket-tools">
          <button className="icon-button" aria-label={`Edit ticket #${ticket.number}`} onClick={() => setEditing(true)}>
            <Pencil size={14} />
          </button>
          <button
            className="icon-button danger"
            aria-label={`Delete ticket #${ticket.number}`}
            disabled={busy}
            onClick={() => {
              if (confirm(`Delete ticket #${ticket.number} “${ticket.title}”? This removes it for everyone.`)) void act(ticket, "delete");
            }}
          >
            <Trash2 size={14} />
          </button>
        </span>
      </div>
      </div>
    </li>
  );
}

type FormValues = Pick<TicketInput, "title" | "details" | "assignee" | "priority" | "status" | "dueAt">;

/** Create or edit a ticket. `compact` shows only title, person and priority (details and due date come later). */
export function TicketForm({
  initial,
  submitLabel,
  compact = false,
  busy = false,
  onSubmit,
  onCancel,
}: {
  initial?: Partial<Ticket>;
  submitLabel: string;
  compact?: boolean;
  busy?: boolean;
  onSubmit: (values: FormValues) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const blank: FormValues = { title: "", details: "", assignee: "", priority: "normal", status: "todo", dueAt: "" };
  const [values, setValues] = useState<FormValues>({ ...blank, ...pick(initial) });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!values.title.trim()) return;
    setSaving(true);
    const submitted = values;
    const saved = await onSubmit({ ...values, title: values.title.trim(), assignee: values.assignee.trim() });
    setSaving(false);
    // Clear for the next ticket, unless something new was typed while this one saved.
    if (saved && !initial) setValues((current) => (current === submitted ? blank : current));
  }

  return (
    <form className={`ticket-form${compact ? " compact" : ""}`} onSubmit={submit}>
      <label className="field ticket-form-title">
        <span>{compact ? "New ticket" : "Title"}</span>
        <input autoFocus={!compact} required maxLength={300} placeholder="What needs doing?" value={values.title} onChange={(e) => set("title", e.target.value)} />
      </label>
      {!compact && (
        <label className="field field-wide">
          <span>
            Details <small>optional</small>
          </span>
          <textarea maxLength={4000} rows={3} placeholder="Links, acceptance notes, anything the next person needs" value={values.details} onChange={(e) => set("details", e.target.value)} />
        </label>
      )}
      <label className="field">
        <span>
          Who <small>empty: anyone</small>
        </span>
        <PersonSelect value={values.assignee} onChange={(name) => set("assignee", name)} />
      </label>
      <label className="field">
        <span>Priority</span>
        <select value={values.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
          {PRIORITIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {!compact && (
        <>
          <label className="field">
            <span>Status</span>
            <select value={values.status} onChange={(e) => set("status", e.target.value as TicketStatus)}>
              {TICKET_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              Due <small>optional</small>
            </span>
            <input type="datetime-local" value={toLocalInput(values.dueAt)} onChange={(e) => set("dueAt", fromLocalInput(e.target.value))} />
          </label>
        </>
      )}
      <div className="form-actions ticket-form-actions">
        <button className="button primary" disabled={saving || busy || !values.title.trim()}>
          {saving ? <Loader2 className="spin" size={16} /> : compact ? <Plus size={16} /> : <Check size={16} />} {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="button ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function pick(t?: Partial<Ticket>): Partial<FormValues> {
  if (!t) return {};
  const { title, details, assignee, priority, status, dueAt } = t;
  return Object.fromEntries(Object.entries({ title, details, assignee, priority, status, dueAt }).filter(([, v]) => v !== undefined));
}
