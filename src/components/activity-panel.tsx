"use client";

import { useEffect, useState } from "react";
import { History, Loader2, RotateCcw } from "lucide-react";
import { api, formatDate, useMounted } from "@/lib/client";
import { collapse, type HistoryEvent } from "@/lib/history";
import type { Hackathon } from "@/lib/model";
import type { Run, Saved } from "./workspace";

const ENTITY: Record<HistoryEvent["entity"], string> = { hackathon: "hackathon", step: "step", ticket: "ticket", link: "link", checkin: "check-in", track: "prize track" };
const VERB: Record<HistoryEvent["kind"], string> = { created: "added", updated: "changed", deleted: "deleted", restored: "put back", voted: "voted on" };

const FIELD: Record<string, string> = {
  done: "done",
  title: "title",
  stage: "stage",
  owner: "owner",
  assignee: "who",
  status: "status",
  priority: "priority",
  dueAt: "due",
  endAt: "deadline",
  startAt: "start",
  registerBy: "registration",
  captain: "captain",
  submission: "submission",
  score: "score",
  targeting: "going for it",
};
const fieldName = (f: string) => FIELD[f] ?? f.replace(/^(\w+)\./, "$1 ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const value = (v: string) => (v === "" ? "nothing" : /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).toLocaleString() : v);

/**
 * Who changed what, when. Loaded on open; reloads when the hackathon changes. Deleted
 * steps, tickets, links, check-ins and tracks can be put back from here.
 */
export function ActivityPanel({ h, run }: { h: Hackathon; run: Run }) {
  const mounted = useMounted();
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<HistoryEvent[] | null>(null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(30);
  const [restoring, setRestoring] = useState("");

  useEffect(() => {
    if (!open) return;
    let live = true;
    api<{ events: HistoryEvent[] }>(`/api/hackathons/${h.id}/history`)
      .then((r) => live && setEvents(r.events))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [open, h.id, h.updatedAt]);

  async function restore(e: HistoryEvent) {
    setRestoring(e.id);
    await run(`restore-${e.id}`, () => api<Saved>(`/api/hackathons/${h.id}/history/${e.id}/restore`, { method: "POST" }));
    setRestoring("");
  }

  // The API sends newest first; collapse works oldest first.
  const items = events ? collapse([...events].reverse()) : [];
  const alive = new Set([...(h.steps ?? []), ...(h.tickets ?? []), ...(h.links ?? []), ...(h.checkins ?? []), ...(h.tracks ?? [])].map((x) => x.id));

  return (
    <section className="card ws-section activity" aria-labelledby="activity-title">
      <div className="ws-section-head">
        <h2 id="activity-title">
          <History size={18} aria-hidden /> Activity
        </h2>
        <button className="button small ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Hide" : "Show who changed what"}
        </button>
      </div>
      {open && error && <p className="note error">{error}</p>}
      {open && !events && !error && (
        <p className="muted small">
          <Loader2 className="spin" size={14} /> Loading…
        </p>
      )}
      {open && events && items.length === 0 && <p className="muted small">No changes recorded yet. Changes made from now on show here, with who made them.</p>}
      {open && items.length > 0 && (
        <ol className="activity-list">
          {items.slice(0, limit).map((e) => (
            <li key={e.id} className={`activity-item kind-${e.kind}`}>
              <div className="activity-line">
                <strong>{e.actor || "Someone"}</strong> {VERB[e.kind]}{" "}
                {e.entity === "hackathon"
                  ? "the hackathon"
                  : e.kind === "created" && e.labels.length > 1
                    ? `${e.labels.length} ${ENTITY[e.entity]}s`
                    : `${ENTITY[e.entity]} “${e.label}”`}
                {e.kind !== "created" && e.count > 1 && <span className="muted small"> ({e.count} changes)</span>}
                <span className="muted small activity-time">{mounted ? formatDate(e.at) : ""}</span>
              </div>
              {e.kind === "created" && e.labels.length > 1 && (
                <ul className="activity-changes">
                  {e.labels.slice(0, 8).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                  {e.labels.length > 8 && <li>and {e.labels.length - 8} more</li>}
                </ul>
              )}
              {e.changes.length > 0 && (
                <ul className="activity-changes">
                  {e.changes.slice(0, 6).map((c) => (
                    <li key={c.field}>
                      {fieldName(c.field)}: <del>{value(c.from)}</del> → <ins>{value(c.to)}</ins>
                    </li>
                  ))}
                </ul>
              )}
              {e.kind === "deleted" && e.entity !== "hackathon" && !alive.has(e.entityId) && (
                <button className="button small outline" disabled={restoring === e.id} onClick={() => restore(e)}>
                  {restoring === e.id ? <Loader2 className="spin" size={14} /> : <RotateCcw size={14} />} Put it back
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      {open && items.length > limit && (
        <button className="button small ghost" onClick={() => setLimit((n) => n + 50)}>
          Show older
        </button>
      )}
    </section>
  );
}
