"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { api, formatDate, useMounted, useNow } from "@/lib/client";
import { countdown, DAY_MS, msLeft, phase, registrationLeft, shortLeftLabel, sortByDeadline, startsInLabel, timeLeftLabel, type Hackathon, type ReminderDays } from "@/lib/model";
import { sourceName } from "@/lib/catalog-sources";
import { imageUrl } from "@/lib/images";
import { HackathonForm } from "./hackathon-form";

type Filter = "open" | "live" | "upcoming" | "not_submitted" | "submitted" | "ended" | "all";
const filters: { id: Filter; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "live", label: "Live now" },
  { id: "upcoming", label: "Starting soon" },
  { id: "not_submitted", label: "Not submitted" },
  { id: "submitted", label: "Submitted" },
  { id: "ended", label: "Ended" },
  { id: "all", label: "All" },
];

export function Timeline({ hackathons, serverNow, hasClaude, initialFilter }: { hackathons: Hackathon[]; serverNow: number; hasClaude: boolean; initialFilter?: string }) {
  const now = useNow(serverNow);
  const mounted = useMounted();
  const [filter, setFilter] = useState<Filter>(filters.some((f) => f.id === initialFilter) ? (initialFilter as Filter) : "open");

  const sorted = sortByDeadline(hackathons, now);
  const visible = sorted.filter((h) => {
    const p = phase(h, now);
    if (filter === "open") return p !== "ended";
    if (filter === "live") return p === "live";
    if (filter === "upcoming") return p === "upcoming";
    if (filter === "not_submitted") return h.status === "not_submitted" && p !== "ended";
    if (filter === "submitted") return h.status === "submitted";
    if (filter === "ended") return p === "ended";
    return true;
  });
  const maxDays = Math.max(7, ...visible.map((h) => msLeft(h, now) / DAY_MS));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * maxDays));

  return (
    <div className="timeline">
      <div className="chips scroll" role="tablist" aria-label="Filter hackathons">
        {filters.map((f) => (
          <button key={f.id} role="tab" aria-selected={filter === f.id} className={`chip ${filter === f.id ? "active" : ""}`} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <p>No hackathons here yet.</p>
          <Link className="button primary" href="/">Add a hackathon</Link>
        </div>
      ) : (
        <>
          {filter !== "ended" && (
            <div className="axis" aria-hidden>
              {ticks.map((t, i) => (
                <span key={i} style={{ left: `${(i / 4) * 100}%` }}>{t}d</span>
              ))}
            </div>
          )}
          <ol className="stack">
            {visible.map((h) => (
              <Row key={h.id} h={h} now={now} maxDays={maxDays} mounted={mounted} hasClaude={hasClaude} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

function Row({ h, now, maxDays, mounted, hasClaude }: { h: Hackathon; now: number; maxDays: number; mounted: boolean; hasClaude: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const left = msLeft(h, now);
  const p = phase(h, now);
  const days = left / DAY_MS;
  const width = Math.max(2, Math.min(100, (days / maxDays) * 100));
  const tone = h.status === "submitted" ? "done" : p === "ended" ? "missed" : p === "upcoming" ? "upcoming" : days <= 2 ? "urgent" : days <= 7 ? "soon" : "later";
  const count = countdown(h, now);
  const countText = count.to === "start" ? `Starts in ${startsInLabel(count.ms)}` : timeLeftLabel(left);
  // Share of the bar spent waiting for the start, drawn striped.
  const waitShare = count.to === "start" && left > 0 ? Math.min(100, (count.ms / left) * 100) : 0;
  const reg = registrationLeft(h, now);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/hackathons/${h.id}`, { method: "PATCH", body });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`Delete “${h.name}” from Hacktrack? This removes it for everyone.`)) return;
    setBusy(true);
    try {
      await api(`/api/hackathons/${h.id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <li className={`row tone-${tone}`} aria-busy={busy}>
      <div className="row-head">
        <div className="row-title">
          <a href={h.url} target="_blank" rel="noreferrer" className="name">
            {h.name} <ExternalLink size={13} aria-hidden />
          </a>
          <span className="meta">
            {h.source !== "manual" && <span className="tag">{sourceName(h.source)}</span>}
            {p === "upcoming" && <span className="tag">Starting soon</span>}
            {reg > 0 && h.status !== "submitted" && (
              <span className={`tag ${reg <= 2 * DAY_MS ? "missed" : "warn"}`}>Registration closes in {startsInLabel(reg)}</span>
            )}
            {reg <= 0 && p === "upcoming" && <span className="tag done">Registration closed</span>}
            {p === "live" && <span className="tag live">Live</span>}
            {h.status === "submitted" && <span className="tag done">Submitted</span>}
            {p === "ended" && h.status !== "submitted" && <span className="tag missed">Not submitted</span>}
          </span>
        </div>
        <p className="row-left" aria-label={countText} title={countText}>
          {count.to === "start" && <span className="row-left-pre">starts in</span>}
          <strong>{shortLeftLabel(count.ms)}</strong>
          {count.to === "end" && left > 0 && <span>left</span>}
        </p>
      </div>

      {p !== "ended" && (
        <div className="track" title={mounted ? (waitShare > 0 ? `Starts ${formatDate(h.startAt)} · Ends ${formatDate(h.endAt)}` : `Ends ${formatDate(h.endAt)}`) : undefined}>
          <div className="bar" style={{ width: `${width}%` }}>
            {waitShare > 0 && <div className="bar-wait" style={{ width: `${waitShare}%` }} />}
          </div>
        </div>
      )}

      <div className="row-foot">
        <div className="dates">
          {mounted && h.registerBy && <span>Register by {formatDate(h.registerBy)}</span>}
          <span>{mounted ? `Start ${formatDate(h.startAt)}` : " "}</span>
          <span>{mounted ? `Deadline ${formatDate(h.endAt)}` : ""}</span>
        </div>
        <div className="row-actions">
          <button
            className={`button small ${h.status === "submitted" ? "success" : "outline"}`}
            aria-pressed={h.status === "submitted"}
            disabled={busy}
            onClick={() => patch({ status: h.status === "submitted" ? "not_submitted" : "submitted" })}
          >
            <Check size={14} /> {h.status === "submitted" ? "Submitted" : "Mark submitted"}
          </button>
          <select aria-label="Reminder interval" value={h.remindEveryDays} disabled={busy || h.status === "submitted"} onChange={(e) => patch({ remindEveryDays: Number(e.target.value) as ReminderDays })}>
            <option value={1}>Remind daily</option>
            <option value={2}>Every 2 days</option>
            <option value={3}>Every 3 days</option>
            <option value={7}>Every 7 days</option>
            <option value={0}>No reminders</option>
          </select>
          <button className="icon-button" aria-label="Edit" aria-expanded={editing} onClick={() => setEditing((v) => !v)}><Pencil size={15} /></button>
          <button className="icon-button danger" aria-label="Delete" onClick={remove} disabled={busy}><Trash2 size={15} /></button>
        </div>
      </div>

      {h.notesImage && !editing && (
        <a className="row-image" href={imageUrl(h.notesImage)} target="_blank" rel="noreferrer" title="Open the notes image">
          {/* eslint-disable-next-line @next/next/no-img-element -- private API image */}
          <img src={imageUrl(h.notesImage)} alt={`Notes image for ${h.name}`} loading="lazy" />
        </a>
      )}
      {error && <p className="note error">{error}</p>}
      {editing && (
        <div className="edit">
          <HackathonForm existing={h} hasClaude={hasClaude} onDone={() => setEditing(false)} />
        </div>
      )}
    </li>
  );
}
