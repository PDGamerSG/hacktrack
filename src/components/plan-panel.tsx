"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Award, Check, ClipboardCheck, Flag, Loader2, Plus, Scale, Sparkles, Ticket, Trash2 } from "lucide-react";
import { api, formatDate, useMounted, useNow } from "@/lib/client";
import type { Hackathon } from "@/lib/model";
import {
  checkpointStatus,
  emptyRules,
  overTrackCap,
  SUBMISSION_STAGES,
  submissionChecklist,
  targeted,
  type Criterion,
  type PrizeTrack,
  type Rules,
  type SubmissionStage,
} from "@/lib/rules";
import { PersonSelect } from "./team";
import type { Run, Saved } from "./workspace";

/** Everything about winning: where the submission stands, timing checkpoints, the rules, and prize tracks. */
export function PlanPanel({ h, busy, run, serverNow, hasClaude }: { h: Hackathon; busy: string; run: Run; serverNow: number; hasClaude: boolean }) {
  return (
    <section className="card ws-section plan" aria-labelledby="plan-title">
      <div className="ws-section-head">
        <h2 id="plan-title">
          <Flag size={18} aria-hidden /> Submission plan
        </h2>
      </div>
      <SubmissionStatus h={h} busy={busy} run={run} />
      <Checkpoints h={h} busy={busy} run={run} serverNow={serverNow} />
      <RulesCard h={h} busy={busy} run={run} hasClaude={hasClaude} />
      <Tracks h={h} busy={busy} run={run} />
    </section>
  );
}

const fields = (h: Hackathon, body: Record<string, unknown>, optimistic: Partial<Hackathon>) => ({
  send: () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body }),
  optimistic: { ...h, ...optimistic },
});

function SubmissionStatus({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const stage = h.submission ?? "";
  const index = SUBMISSION_STAGES.findIndex((s) => s.id === stage);
  const set = (id: SubmissionStage | "") => {
    const f = fields(h, { submission: id }, { submission: id || undefined, status: id && id !== "draft" ? "submitted" : "not_submitted" });
    void run("submission", f.send, f.optimistic);
  };
  return (
    <div className="plan-block">
      <h3>Where the submission is</h3>
      <ol className="stage-steps" aria-label="Submission stage">
        {SUBMISSION_STAGES.map((s, i) => (
          <li key={s.id || "none"}>
            <button className={`stage-step${i <= index ? " reached" : ""}${i === index ? " current" : ""}`} aria-pressed={i === index} disabled={busy === "submission"} onClick={() => set(s.id)}>
              {i < index ? <Check size={13} aria-hidden /> : <span className="stage-dot" aria-hidden />} {s.label}
            </button>
          </li>
        ))}
      </ol>
      <div className="plan-flags">
        <label className="check small">
          <input
            type="checkbox"
            checked={Boolean(h.placeholderVideo)}
            onChange={(e) => {
              const f = fields(h, { placeholderVideo: e.target.checked }, { placeholderVideo: e.target.checked || undefined });
              void run("placeholder", f.send, f.optimistic);
            }}
          />
          The submitted video is a placeholder
        </label>
        {h.placeholderVideo && (
          <span className="tag missed">
            <AlertTriangle size={12} aria-hidden /> Replace the video before the deadline
          </span>
        )}
        {h.rules?.submitter ? (
          <span className="tag">Submits: {h.rules.submitter}</span>
        ) : (
          <span className="tag warn" title="Some platforms let only one account submit. Decide whose, and make sure every teammate is added.">
            <AlertTriangle size={12} aria-hidden /> Whose account submits? Set it in the rules
          </span>
        )}
      </div>
    </div>
  );
}

function Checkpoints({ h, busy, run, serverNow }: { h: Hackathon; busy: string; run: Run; serverNow: number }) {
  const now = useNow(serverNow);
  const mounted = useMounted();
  const { list, late: lateList } = checkpointStatus(h, now);
  const lateIds = new Set(lateList.map((c) => c.id));
  if (!list.length) return null;
  const tick = (id: string, done: boolean) =>
    run(`checkpoint-${id}`, () => api<Saved>(`/api/hackathons/${h.id}/checkpoints`, { method: "PUT", body: { checkpoint: id, done } }), {
      ...h,
      checkpoints: done ? { ...h.checkpoints, [id]: { doneAt: new Date().toISOString(), by: "" } } : Object.fromEntries(Object.entries(h.checkpoints ?? {}).filter(([k]) => k !== id)),
    });
  return (
    <div className="plan-block">
      <h3>Checkpoints</h3>
      <ul className="checkpoints">
        {list.map((c) => {
          const late = mounted && lateIds.has(c.id);
          return (
            <li key={c.id} className={`checkpoint${c.mark ? " done" : ""}${late ? " late" : ""}`}>
              <label className="step-check">
                <input type="checkbox" checked={Boolean(c.mark)} disabled={busy === `checkpoint-${c.id}`} onChange={(e) => tick(c.id, e.target.checked)} />
                <span>
                  <b>{c.label}</b> <span className="muted small">{c.hint}</span>
                </span>
              </label>
              <span className={`tag ${c.mark ? "done" : late ? "missed" : ""}`}>
                {c.mark ? `Done${c.mark.by ? ` · ${c.mark.by}` : ""}` : mounted ? `${c.dueAt < now ? "Was due" : "By"} ${formatDate(new Date(c.dueAt).toISOString())}` : "By"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RulesCard({ h, busy, run, hasClaude }: { h: Hackathon; busy: string; run: Run; hasClaude: boolean }) {
  const rules: Rules = { ...emptyRules(), ...h.rules };
  const [draft, setDraft] = useState<Rules | null>(null);
  const r = draft ?? rules;
  const set = <K extends keyof Rules>(key: K, value: Rules[K]) => setDraft({ ...r, [key]: value });
  const setCriterion = (id: string, patch: Partial<Criterion>) => set("criteria", r.criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const weights = r.criteria.reduce((n, c) => n + c.weight, 0);
  const missingEvidence = rules.criteria.filter((c) => !c.evidence).length;
  const checklistLeft = submissionChecklist(h).filter((t) => !(h.steps ?? []).some((s) => s.title.trim().toLowerCase() === t.toLowerCase())).length;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { criteria, eligibility, reusePolicy, videoMaxMinutes, maxTracks, submitter, notes } = draft;
    const body = { criteria, eligibility, reusePolicy, videoMaxMinutes, maxTracks, submitter, notes };
    if (await run("rules", () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body: { rules: body } }), { ...h, rules: draft })) setDraft(null);
  }

  return (
    <div className="plan-block">
      <div className="plan-block-head">
        <h3>
          <Scale size={15} aria-hidden /> Rules and judging
        </h3>
        <span className="plan-actions">
          {hasClaude && (
            <button
              className="button small ghost"
              disabled={busy === "extract"}
              title="Claude reads the hackathon page and fills in what is empty here"
              onClick={() => run("extract", () => api<Saved>(`/api/hackathons/${h.id}/rules/extract`, { method: "POST" }))}
            >
              {busy === "extract" ? <Loader2 className="spin" size={14} /> : <Sparkles size={14} />} Read the rules
            </button>
          )}
          <button
            className="button small outline"
            disabled={busy === "checklist" || checklistLeft === 0}
            title={checklistLeft ? `Adds ${checklistLeft} steps to the Submission stage` : "Already in the Submission stage"}
            onClick={() => run("checklist", () => api<Saved>(`/api/hackathons/${h.id}/checklist`, { method: "POST" }))}
          >
            {busy === "checklist" ? <Loader2 className="spin" size={14} /> : <ClipboardCheck size={14} />} {checklistLeft ? "Add submission checklist" : "Checklist added"}
          </button>
        </span>
      </div>
      {rules.extractedAt && !draft && <p className="muted small">Read from the hackathon page on {new Date(rules.extractedAt).toLocaleDateString()}. Check it against the page.</p>}
      {missingEvidence > 0 && !draft && (
        <p className="note warn small">
          {missingEvidence} judging criteri{missingEvidence === 1 ? "on has" : "a have"} no evidence yet. Say where the demo or write-up shows each one.
        </p>
      )}
      <form className="rules-form" onSubmit={save}>
        <div className="criteria">
          <div className="criteria-head">
            <span>Judging criterion</span>
            <span>Weight %</span>
            <span>Where we show it</span>
            <span />
          </div>
          {r.criteria.map((c) => (
            <div key={c.id} className={`criterion${c.evidence ? "" : " no-evidence"}`}>
              <input aria-label="Criterion" maxLength={120} value={c.name} onChange={(e) => setCriterion(c.id, { name: e.target.value })} />
              <input aria-label="Weight" type="number" min={0} max={100} value={c.weight || ""} onChange={(e) => setCriterion(c.id, { weight: Number(e.target.value) || 0 })} />
              <input aria-label="Evidence" maxLength={500} placeholder="Demo at 0:40, README section…" value={c.evidence} onChange={(e) => setCriterion(c.id, { evidence: e.target.value })} />
              <button type="button" className="icon-button danger" aria-label={`Remove ${c.name || "criterion"}`} onClick={() => set("criteria", r.criteria.filter((x) => x.id !== c.id))}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="button small ghost" onClick={() => set("criteria", [...r.criteria, { id: crypto.randomUUID(), name: "", weight: 0, evidence: "" }])}>
            <Plus size={14} /> Add criterion
          </button>
          {weights > 0 && weights !== 100 && <p className="muted small">Weights add up to {weights}%.</p>}
        </div>
        <div className="rules-grid">
          <label className="field">
            <span>Whose account submits</span>
            <PersonSelect value={r.submitter} emptyLabel="Not decided" onChange={(v) => set("submitter", v)} />
          </label>
          <label className="field">
            <span>
              Video limit <small>minutes</small>
            </span>
            <input type="number" min={0} max={60} value={r.videoMaxMinutes || ""} placeholder="Not stated" onChange={(e) => set("videoMaxMinutes", Number(e.target.value) || 0)} />
          </label>
          <label className="field">
            <span>
              Prize tracks allowed <small>per project</small>
            </span>
            <input type="number" min={0} max={50} value={r.maxTracks || ""} placeholder="No limit" onChange={(e) => set("maxTracks", Number(e.target.value) || 0)} />
          </label>
          <label className="field field-wide">
            <span>Who can enter</span>
            <textarea rows={2} maxLength={2000} placeholder="Age, country, students only, team size…" value={r.eligibility} onChange={(e) => set("eligibility", e.target.value)} />
          </label>
          <label className="field field-wide">
            <span>Earlier work</span>
            <textarea rows={2} maxLength={2000} placeholder="What the rules say about code written before the event" value={r.reusePolicy} onChange={(e) => set("reusePolicy", e.target.value)} />
          </label>
          <label className="field field-wide">
            <span>
              Notes <small>optional</small>
            </span>
            <textarea rows={2} maxLength={2000} value={r.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>
        </div>
        {draft && (
          <div className="form-actions">
            <button className="button primary small" disabled={busy === "rules"}>
              {busy === "rules" ? <Loader2 className="spin" size={14} /> : <Check size={14} />} Save rules
            </button>
            <button type="button" className="button ghost small" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

const blankTrack = { name: "", sponsor: "", prize: "", requirements: "" };

function Tracks({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const tracks = h.tracks ?? [];
  const base = `/api/hackathons/${h.id}/tracks`;
  const [values, setValues] = useState(blankTrack);
  const [adding, setAdding] = useState(false);
  const going = targeted(h).length;
  const alive = new Set((h.tickets ?? []).map((t) => t.id));

  const patch = (t: PrizeTrack, change: Partial<PrizeTrack>) =>
    run(`track-${t.id}`, () => api<Saved>(`${base}/${t.id}`, { method: "PATCH", body: change }), { ...h, tracks: tracks.map((x) => (x.id === t.id ? { ...x, ...change } : x)) });

  async function add(e: FormEvent) {
    e.preventDefault();
    const sent = values;
    if (await run("add-track", () => api<Saved>(base, { body: { ...sent, owner: "", targeting: true } }))) {
      setValues((current) => (current === sent ? blankTrack : current));
      setAdding(false);
    }
  }

  return (
    <div className="plan-block">
      <div className="plan-block-head">
        <h3>
          <Award size={15} aria-hidden /> Prizes and tracks
        </h3>
        <span className="muted small">
          Going for {going}
          {h.rules?.maxTracks ? ` of ${h.rules.maxTracks} allowed` : ""}
        </span>
      </div>
      {overTrackCap(h) && (
        <p className="note warn small">
          <AlertTriangle size={14} aria-hidden /> The rules allow {h.rules!.maxTracks} track{h.rules!.maxTracks === 1 ? "" : "s"} per project. Pick the ones that fit best.
        </p>
      )}
      {tracks.length > 0 && (
        <ul className="prize-tracks">
          {tracks.map((t) => {
            const made = (t.ticketIds ?? []).some((id) => alive.has(id));
            return (
              <li key={t.id} className={`prize-track${t.targeting ? " targeting" : ""}`} aria-busy={busy === `track-${t.id}`}>
                <label className="check">
                  <input type="checkbox" checked={t.targeting} onChange={(e) => patch(t, { targeting: e.target.checked })} />
                  <span>
                    <b>{t.name}</b>
                    {t.sponsor && <span className="muted"> · {t.sponsor}</span>}
                    {t.prize && <span className="tag">{t.prize}</span>}
                  </span>
                </label>
                {t.requirements && <p className="muted small prize-req">{t.requirements}</p>}
                {t.targeting && (
                  <div className="prize-actions">
                    <PersonSelect label={`Owner of ${t.name}`} emptyLabel="No owner" value={t.owner} onChange={(owner) => patch(t, { owner })} />
                    <button
                      className="button small outline"
                      disabled={made || busy === `track-${t.id}`}
                      title={made ? "Its tickets are on the board" : "A ticket for the requirements and one for the “how we used it” paragraph"}
                      onClick={() => run(`track-${t.id}`, () => api<Saved>(`${base}/${t.id}/tickets`, { method: "POST" }))}
                    >
                      <Ticket size={14} /> {made ? "Tickets made" : "Make tickets"}
                    </button>
                  </div>
                )}
                <button
                  className="icon-button danger prize-delete"
                  aria-label={`Delete ${t.name}`}
                  onClick={() => {
                    if (confirm(`Delete the “${t.name}” track? You can put it back from Activity.`))
                      void run(`track-${t.id}`, () => api<Saved>(`${base}/${t.id}`, { method: "DELETE" }), { ...h, tracks: tracks.filter((x) => x.id !== t.id) });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {adding ? (
        <form className="prize-form" onSubmit={add}>
          <label className="field">
            <span>Prize or track</span>
            <input autoFocus required maxLength={200} value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} />
          </label>
          <label className="field">
            <span>
              Sponsor <small>optional</small>
            </span>
            <input maxLength={120} value={values.sponsor} onChange={(e) => setValues({ ...values, sponsor: e.target.value })} />
          </label>
          <label className="field">
            <span>
              Prize <small>optional</small>
            </span>
            <input maxLength={120} placeholder="$500" value={values.prize} onChange={(e) => setValues({ ...values, prize: e.target.value })} />
          </label>
          <label className="field field-wide">
            <span>
              What it requires <small>optional</small>
            </span>
            <input maxLength={2000} placeholder="Use their API, explain how…" value={values.requirements} onChange={(e) => setValues({ ...values, requirements: e.target.value })} />
          </label>
          <div className="form-actions">
            <button className="button primary small" disabled={busy === "add-track" || !values.name.trim()}>
              {busy === "add-track" ? <Loader2 className="spin" size={14} /> : <Plus size={14} />} Add track
            </button>
            <button type="button" className="button ghost small" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="button small ghost" onClick={() => setAdding(true)}>
          <Plus size={14} /> Add a prize or track
        </button>
      )}
    </div>
  );
}
