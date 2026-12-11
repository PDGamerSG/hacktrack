"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, ArrowRight, ListChecks, UserRound, Users } from "lucide-react";
import { api, useNow } from "@/lib/client";
import { countdown, phase, shortLeftLabel, sortByDeadline, type Hackathon } from "@/lib/model";
import { DOING_LIMIT, hackathonDays, teamLoad } from "@/lib/load";
import { isStale, samePerson, sortTickets, type Ticket } from "@/lib/tickets";
import { STAGES, type Step } from "@/lib/workflow";
import { useMyName, useTeamNames } from "./team";
import { isVote, TicketCard, TicketForm, type TicketAct } from "./tickets";

type StatusFilter = "open" | "todo" | "doing" | "done" | "all";
const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "open", label: "Remaining" },
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];
/** "everyone", "anyone" (nobody on it yet), "me", or a person's name. */
type WhoFilter = string;

const stageLabel = (id: Step["stage"]) => STAGES.find((s) => s.id === id)!.label;

export function TasksView({ hackathons, serverNow, initial }: { hackathons: Hackathon[]; serverNow: number; initial: { hackathon?: string; status?: string; who?: string } }) {
  const router = useRouter();
  const now = useNow(serverNow);
  const me = useMyName();
  const team = useTeamNames();
  const [hackathonId, setHackathonId] = useState(hackathons.some((h) => h.id === initial.hackathon) ? initial.hackathon! : "all");
  const [status, setStatus] = useState<StatusFilter>(STATUS_FILTERS.some((f) => f.id === initial.status) ? (initial.status as StatusFilter) : "open");
  const [who, setWho] = useState<WhoFilter>(initial.who || "everyone");
  const [showSteps, setShowSteps] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  /** Keeps the filters in the address, so a filtered view can be shared or bookmarked. */
  function setFilter(next: { hackathon?: string; status?: StatusFilter; who?: WhoFilter }) {
    const h = next.hackathon ?? hackathonId, s = next.status ?? status, w = next.who ?? who;
    if (next.hackathon !== undefined) setHackathonId(next.hackathon);
    if (next.status !== undefined) setStatus(next.status);
    if (next.who !== undefined) setWho(next.who);
    const params = new URLSearchParams();
    if (h !== "all") params.set("hackathon", h);
    if (s !== "open") params.set("status", s);
    if (w !== "everyone") params.set("who", w);
    window.history.replaceState(null, "", params.size ? `/tasks?${params}` : "/tasks");
  }

  async function send(key: string, request: () => Promise<unknown>) {
    setBusy(key);
    setError("");
    try {
      await request();
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }

  const actFor = (h: Hackathon): TicketAct => (t, change) =>
    send(`ticket-${t.id}`, () =>
      change === "delete"
        ? api(`/api/hackathons/${h.id}/tickets/${t.id}`, { method: "DELETE" })
        : isVote(change)
          ? api(`/api/hackathons/${h.id}/tickets/${t.id}/vote`, { method: "PUT", body: { voter: change.voter, value: change.vote, name: change.name } })
          : api(`/api/hackathons/${h.id}/tickets/${t.id}`, { method: "PATCH", body: change }),
    );

  // The team, plus anyone still named on a ticket who has left the list.
  const people = [...team];
  for (const t of hackathons.flatMap((h) => h.tickets ?? []))
    if (t.assignee && !people.some((p) => samePerson(p, t.assignee))) people.push(t.assignee);
  const load = teamLoad(hackathons, team, now).filter((l) => l.open || l.clashes.length);
  const matchesWho = (t: Ticket) =>
    who === "everyone" ? true : who === "anyone" ? !t.assignee : who === "me" ? Boolean(me && t.assignee && samePerson(me, t.assignee)) : samePerson(t.assignee, who);
  const matchesStatus = (t: Ticket) => (status === "open" ? t.status !== "done" : status === "all" ? true : t.status === status);
  const stepsShown = showSteps && who === "everyone" && (status === "open" || status === "todo" || status === "all");

  const scope = sortByDeadline(hackathons, now).filter((h) => hackathonId === "all" || h.id === hackathonId);
  const groups = scope
    .map((h) => ({
      h,
      tickets: sortTickets((h.tickets ?? []).filter((t) => matchesStatus(t) && matchesWho(t)), now),
      steps: stepsShown ? (h.steps ?? []).filter((s) => !s.done) : [],
    }))
    .filter((g) => hackathonId !== "all" || g.tickets.length || g.steps.length);

  const ticketTotal = groups.reduce((n, g) => n + g.tickets.length, 0);
  const stepTotal = groups.reduce((n, g) => n + g.steps.length, 0);
  const unassigned = groups.reduce((n, g) => n + g.tickets.filter((t) => t.status !== "done" && !t.assignee).length, 0);

  return (
    <div className="tasks">
      <div className="tasks-filters">
        <label className="field">
          <span>Hackathon</span>
          <select value={hackathonId} onChange={(e) => setFilter({ hackathon: e.target.value })}>
            <option value="all">All hackathons</option>
            {sortByDeadline(hackathons, now).map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
                {phase(h, now) === "ended" ? " (ended)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Who</span>
          <select value={who} onChange={(e) => setFilter({ who: e.target.value })}>
            <option value="everyone">Everyone</option>
            <option value="anyone">Nobody yet (anyone can take)</option>
            <option value="me" disabled={!me}>
              {me ? `Me (${me})` : "Me (pick your name at the top)"}
            </option>
            {people
              .filter((p) => !me || !samePerson(p, me))
              .map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
          </select>
        </label>
      </div>
      {load.length > 0 && <Workload load={load} onPick={(name) => setFilter({ who: name, status: "open" })} />}
      <div className="timeline-bar">
        <div className="chips scroll" role="tablist" aria-label="Ticket status">
          {STATUS_FILTERS.map((f) => (
            <button key={f.id} role="tab" aria-selected={status === f.id} className={`chip ${status === f.id ? "active" : ""}`} onClick={() => setFilter({ status: f.id })}>
              {f.label}
            </button>
          ))}
        </div>
        <label className="check small">
          <input type="checkbox" checked={showSteps} onChange={(e) => setShowSteps(e.target.checked)} /> Workflow steps
        </label>
      </div>
      <p className="muted small tasks-summary" aria-live="polite">
        {ticketTotal} ticket{ticketTotal === 1 ? "" : "s"}
        {status !== "done" && unassigned > 0 && ` (${unassigned} for anyone)`}
        {stepsShown && ` · ${stepTotal} workflow step${stepTotal === 1 ? "" : "s"} left`}
        {hackathonId === "all" && ` · ${groups.length} hackathon${groups.length === 1 ? "" : "s"}`}
      </p>
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}

      {groups.length === 0 ? (
        <div className="empty">
          <p>{hackathons.length === 0 ? "No hackathons yet." : "Nothing here. Every matching ticket and step is done."}</p>
          <Link className="button primary" href={hackathons.length === 0 ? "/" : "/timeline"}>
            {hackathons.length === 0 ? "Add a hackathon" : "Open timeline"}
          </Link>
        </div>
      ) : (
        <div className="task-groups">
          {groups.map(({ h, tickets, steps }) => {
            const p = phase(h, now);
            const count = countdown(h, now);
            return (
              <section key={h.id} className="card task-group" aria-labelledby={`group-${h.id}`}>
                <header className="task-group-head">
                  <div className="row-title">
                    <Link id={`group-${h.id}`} href={`/hackathons/${h.id}`} className="name">
                      {h.name}
                    </Link>
                    <span className="meta">
                      {p === "live" && <span className="tag live">Live</span>}
                      {p === "upcoming" && <span className="tag">Starts in {shortLeftLabel(count.ms)}</span>}
                      {p === "ended" && <span className="tag done">Ended</span>}
                      {h.status === "submitted" && <span className="tag done">Submitted</span>}
                    </span>
                  </div>
                  {p !== "ended" && (
                    <p className="row-left">
                      <strong>{shortLeftLabel(count.ms)}</strong>
                      <span>{count.to === "start" ? "to start" : "left"}</span>
                    </p>
                  )}
                </header>

                {hackathonId === h.id && (
                  <TicketForm
                    compact
                    submitLabel="Add ticket"
                    busy={busy === `add-${h.id}`}
                    onSubmit={(values) => send(`add-${h.id}`, () => api(`/api/hackathons/${h.id}/tickets`, { body: values }))}
                  />
                )}

                {tickets.length > 0 && (
                  <ul className="ticket-list">
                    {tickets.map((t) => (
                      <TicketCard key={t.id} ticket={t} busy={busy === `ticket-${t.id}`} act={actFor(h)} now={now} stale={isStale(t, hackathonDays(h), now)} />
                    ))}
                  </ul>
                )}
                {tickets.length === 0 && hackathonId === h.id && <p className="muted small">No matching tickets.</p>}

                {steps.length > 0 && (
                  <div className="task-steps">
                    <h3>
                      <ListChecks size={15} aria-hidden /> Workflow steps left
                    </h3>
                    <ul className="step-list">
                      {steps.map((s) => (
                        <li key={s.id} className="step" aria-busy={busy === `step-${s.id}`}>
                          <label className="step-check">
                            <input
                              type="checkbox"
                              checked={false}
                              disabled={busy === `step-${s.id}`}
                              onChange={() => send(`step-${s.id}`, () => api(`/api/hackathons/${h.id}/steps/${s.id}`, { method: "PATCH", body: { done: true } }))}
                            />
                            <span>{s.title}</span>
                          </label>
                          {s.owner && (
                            <span className="tag">
                              <UserRound size={12} aria-hidden /> {s.owner}
                            </span>
                          )}
                          <span className="tag">{stageLabel(s.stage)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Link className="button small ghost task-open" href={`/hackathons/${h.id}`}>
                  Open hackathon <ArrowRight size={14} aria-hidden />
                </Link>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Per person: tickets in progress against the soft limit, and deadlines that land in the same two days. */
function Workload({ load, onPick }: { load: ReturnType<typeof teamLoad>; onPick: (name: string) => void }) {
  return (
    <section className="card workload" aria-labelledby="workload-title">
      <h2 id="workload-title">
        <Users size={16} aria-hidden /> Who has what
      </h2>
      <ul>
        {load.map((l) => {
          const over = l.doing > DOING_LIMIT;
          return (
            <li key={l.name} className={over || l.clashes.length ? "warn" : ""}>
              <button className="link-button" onClick={() => onPick(l.name)}>
                {l.name}
              </button>
              <span className={`tag ${over ? "warn" : ""}`} title={`More than ${DOING_LIMIT} in progress at once usually means some of it is stuck.`}>
                {l.doing} in progress{over ? ` (over ${DOING_LIMIT})` : ""}
              </span>
              <span className="tag">{l.open} open</span>
              {l.clashes.map(([a, b]) => (
                <span key={`${a.id}-${b.id}`} className="tag warn" title="Both deadlines fall within 48 hours of each other. Plan who covers which.">
                  <AlertTriangle size={12} aria-hidden /> {a.name} and {b.name} end within 2 days
                </span>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
