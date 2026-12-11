"use client";

import { useState, type FormEvent } from "react";
import { Activity, Loader2, Send } from "lucide-react";
import { api, formatDate, useMounted, useNow } from "@/lib/client";
import { checkinState, HEALTH, healthLabel, type Health } from "@/lib/checkins";
import type { Hackathon } from "@/lib/model";
import { requestPick, useMe } from "./team";
import type { Run, Saved } from "./workspace";

const ago = (ms: number) => {
  const h = Math.floor(ms / 3_600_000);
  return h < 1 ? "less than an hour" : h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`;
};

/** "Check-in due" / "Update missing", for the header and the timeline. */
export function CheckinBadge({ h, now, mounted }: { h: Hackathon; now: number; mounted: boolean }) {
  if (!mounted) return null;
  const c = checkinState(h, now);
  const last = h.checkins?.at(-1);
  return (
    <>
      {last && last.health !== "on_track" && c.state !== "not_needed" && <span className={`tag ${last.health === "off_track" ? "missed" : "warn"}`}>{healthLabel(last.health)}</span>}
      {c.state === "due" && <span className="tag warn" title={`No check-in for ${ago(c.since)}. Every ${c.cadence} h keeps the team in step.`}>Check-in due</span>}
      {c.state === "missing" && <span className="tag missed" title={`No check-in for ${ago(c.since)}.`}>Update missing</span>}
    </>
  );
}

const blank = { health: "on_track" as Health, blockers: "", help: "", note: "" };

/** Short status updates while the hackathon runs. Blockers and help first: that is what teammates can act on. */
export function CheckinPanel({ h, busy, run, serverNow }: { h: Hackathon; busy: string; run: Run; serverNow: number }) {
  const now = useNow(serverNow);
  const mounted = useMounted();
  const me = useMe();
  const [values, setValues] = useState(blank);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const c = checkinState(h, now);
  const list = [...(h.checkins ?? [])].reverse();
  // Before the start or after the end with no check-ins, the panel only takes space.
  if (c.state === "not_needed" && !list.length) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!me) return requestPick();
    const sent = values;
    const saved = await run("checkin", () => api<Saved>(`/api/hackathons/${h.id}/checkins`, { body: sent }));
    if (saved) {
      setValues((current) => (current === sent ? blank : current));
      setOpen(false);
    }
  }

  const shown = showAll ? list : list.slice(0, 3);
  return (
    <section className="card ws-section" aria-labelledby="checkins-title">
      <div className="ws-section-head">
        <h2 id="checkins-title">
          <Activity size={18} aria-hidden /> Check-ins
        </h2>
        <p className="muted small">
          {c.state === "not_needed"
            ? "Not needed now"
            : c.state === "optional"
              ? "Not expected until a captain is picked"
              : mounted && c.last ? `Last ${ago(now - Date.parse(c.last.at))} ago · every ${c.cadence} h` : `Every ${c.cadence} h while it runs`}
          {" "}
          <CheckinBadge h={h} now={now} mounted={mounted} />
        </p>
      </div>
      {c.state !== "not_needed" && !open && (
        <button className="button small outline" onClick={() => (me ? setOpen(true) : requestPick())}>
          <Send size={14} aria-hidden /> Post a check-in
        </button>
      )}
      {open && (
        <form className="checkin-form" onSubmit={submit}>
          <fieldset className="health-pick">
            <legend>How is it going?</legend>
            {HEALTH.map((x) => (
              <label key={x.id} className={`chip health-${x.id}${values.health === x.id ? " active" : ""}`}>
                <input type="radio" name="health" value={x.id} checked={values.health === x.id} onChange={() => setValues({ ...values, health: x.id })} /> {x.label}
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>
              Blocked on <small>optional</small>
            </span>
            <input maxLength={1000} placeholder="What is in the way?" value={values.blockers} onChange={(e) => setValues({ ...values, blockers: e.target.value })} />
          </label>
          <label className="field">
            <span>
              Help needed <small>optional</small>
            </span>
            <input maxLength={1000} placeholder="From whom, with what?" value={values.help} onChange={(e) => setValues({ ...values, help: e.target.value })} />
          </label>
          <label className="field field-wide">
            <span>
              Note <small>optional</small>
            </span>
            <input maxLength={1000} placeholder="Anything else the team should know" value={values.note} onChange={(e) => setValues({ ...values, note: e.target.value })} />
          </label>
          <div className="form-actions">
            <button className="button primary small" disabled={busy === "checkin"}>
              {busy === "checkin" ? <Loader2 className="spin" size={14} /> : <Send size={14} />} Post as {me?.name}
            </button>
            <button type="button" className="button ghost small" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {list.length > 0 && (
        <ul className="checkin-list">
          {shown.map((x) => (
            <li key={x.id} className={`checkin health-${x.health}`}>
              <div className="checkin-head">
                <strong>{x.by}</strong>
                <span className={`tag ${x.health === "on_track" ? "done" : x.health === "at_risk" ? "warn" : "missed"}`}>{healthLabel(x.health)}</span>
                <span className="muted small">{mounted ? formatDate(x.at) : ""}</span>
              </div>
              {x.blockers && (
                <p>
                  <b>Blocked:</b> {x.blockers}
                </p>
              )}
              {x.help && (
                <p>
                  <b>Help:</b> {x.help}
                </p>
              )}
              {x.note && <p className="muted">{x.note}</p>}
            </li>
          ))}
        </ul>
      )}
      {list.length > 3 && (
        <button className="button small ghost" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}
