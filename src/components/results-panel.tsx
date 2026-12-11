"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Check, Loader2, MessageSquareQuote, Plus, RotateCcw, Trophy } from "lucide-react";
import { api, formatDate, fromLocalInput, toLocalInput, useMounted, useNow } from "@/lib/client";
import { phase, type Hackathon } from "@/lib/model";
import { daysWaiting, MAX_RETRO_ACTIONS, PAYOUT_STAGES, RESULTS, type Outcome, type Payout, type PayoutStage, type Result } from "@/lib/results";
import type { Ticket } from "@/lib/tickets";
import { PersonSelect, useTeamNames } from "./team";
import type { Run, Saved } from "./workspace";

const blankOutcome: Outcome = { result: "waiting", placement: "", prize: "", resultsUrl: "", resultsAt: "", notes: "" };
type PayoutDraft = Omit<Payout, "stageAt" | "announcedAt" | "reminded">;

/** After the deadline: the result, the prize money until everyone is paid, and the retro. */
export function ResultsPanel({ h, busy, run, serverNow }: { h: Hackathon; busy: string; run: Run; serverNow: number }) {
  const now = useNow(serverNow);
  const ended = phase(h, now) === "ended" || h.status === "submitted";
  if (!ended && !h.outcome && !h.retro) return null;
  return (
    <section className="card ws-section" aria-labelledby="results-title">
      <div className="ws-section-head">
        <h2 id="results-title">
          <Trophy size={18} aria-hidden /> Results and retro
        </h2>
      </div>
      <OutcomeCard h={h} busy={busy} run={run} />
      {h.outcome?.result === "won" && <PayoutCard h={h} busy={busy} run={run} now={now} />}
      <RetroCard h={h} busy={busy} run={run} />
    </section>
  );
}

function OutcomeCard({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const saved = h.outcome ?? blankOutcome;
  const [draft, setDraft] = useState<Outcome | null>(null);
  const o = draft ?? saved;
  const set = <K extends keyof Outcome>(k: K, v: Outcome[K]) => setDraft({ ...o, [k]: v });
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (await run("outcome", () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body: { outcome: draft } }), { ...h, outcome: draft })) setDraft(null);
  }
  return (
    <form className="plan-block results-form" onSubmit={save}>
      <h3>Result</h3>
      <div className="rules-grid">
        <label className="field">
          <span>Result</span>
          <select value={o.result} onChange={(e) => set("result", e.target.value as Result)}>
            {RESULTS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        {(o.result === "won" || o.result === "finalist") && (
          <>
            <label className="field">
              <span>Placement</span>
              <input maxLength={200} placeholder="1st place, Best use of …" value={o.placement} onChange={(e) => set("placement", e.target.value)} />
            </label>
            <label className="field">
              <span>Prize</span>
              <input maxLength={200} placeholder="$1,000" value={o.prize} onChange={(e) => set("prize", e.target.value)} />
            </label>
          </>
        )}
        <label className="field">
          <span>
            Results page <small>optional</small>
          </span>
          <input type="url" maxLength={2000} placeholder="https://…" value={o.resultsUrl} onChange={(e) => set("resultsUrl", e.target.value)} />
        </label>
        <label className="field">
          <span>
            Results out <small>optional</small>
          </span>
          <input type="datetime-local" value={toLocalInput(o.resultsAt)} onChange={(e) => set("resultsAt", fromLocalInput(e.target.value))} />
        </label>
      </div>
      {!draft && saved.resultsUrl && (
        <a href={saved.resultsUrl} target="_blank" rel="noreferrer" className="small">
          Open the results
        </a>
      )}
      {draft && (
        <div className="form-actions">
          <button className="button primary small" disabled={busy === "outcome"}>
            {busy === "outcome" ? <Loader2 className="spin" size={14} /> : <Check size={14} />} Save result
          </button>
          <button type="button" className="button ghost small" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      )}
    </form>
  );
}

function PayoutCard({ h, busy, run, now }: { h: Hackathon; busy: string; run: Run; now: number }) {
  const team = useTeamNames();
  const mounted = useMounted();
  const fresh: PayoutDraft = { representative: h.captain ?? "", amount: 0, currency: "USD", stage: "announced", split: [] };
  const saved: PayoutDraft = h.payout ? { representative: h.payout.representative, amount: h.payout.amount, currency: h.payout.currency, stage: h.payout.stage, split: h.payout.split } : fresh;
  const [draft, setDraft] = useState<PayoutDraft | null>(null);
  const p = draft ?? saved;
  const set = <K extends keyof PayoutDraft>(k: K, v: PayoutDraft[K]) => setDraft({ ...p, [k]: v });
  const shared = p.split.reduce((n, s) => n + s.share, 0);
  const waiting = h.payout && h.payout.stage !== "paid" ? daysWaiting(h.payout, now) : 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (await run("payout", () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body: { payout: draft } }))) setDraft(null);
  }

  return (
    <form className="plan-block payout" onSubmit={save}>
      <div className="plan-block-head">
        <h3>Prize money</h3>
        {mounted && waiting >= 14 && <span className="tag warn">Not paid after {waiting} days</span>}
      </div>
      <p className="muted small">Status only. Never put bank, tax or card details here.</p>
      <ol className="stage-steps" aria-label="Payout stage">
        {PAYOUT_STAGES.map((s, i) => {
          const at = h.payout?.stageAt?.[s.id];
          const index = PAYOUT_STAGES.findIndex((x) => x.id === p.stage);
          return (
            <li key={s.id}>
              <button type="button" className={`stage-step${i <= index ? " reached" : ""}${i === index ? " current" : ""}`} aria-pressed={i === index} onClick={() => set("stage", s.id as PayoutStage)}>
                {i < index ? <Check size={13} aria-hidden /> : <span className="stage-dot" aria-hidden />} {s.label}
                {mounted && at && <small>{new Date(at).toLocaleDateString()}</small>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="rules-grid">
        <label className="field">
          <span>Receives and splits it</span>
          <PersonSelect value={p.representative} emptyLabel="Not decided" onChange={(v) => set("representative", v)} />
        </label>
        <label className="field">
          <span>Amount</span>
          <input type="number" min={0} step="0.01" value={p.amount || ""} onChange={(e) => set("amount", Number(e.target.value) || 0)} />
        </label>
        <label className="field">
          <span>Currency</span>
          <input maxLength={10} value={p.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} />
        </label>
      </div>
      <div className="split">
        <h4>Split</h4>
        {p.split.map((s, i) => (
          <div key={i} className="split-row">
            <PersonSelect label="Person" emptyLabel="Pick a person" value={s.member} onChange={(member) => set("split", p.split.map((x, j) => (j === i ? { ...x, member } : x)))} />
            <input aria-label="Share" type="number" min={0} step="0.01" value={s.share || ""} onChange={(e) => set("split", p.split.map((x, j) => (j === i ? { ...x, share: Number(e.target.value) || 0 } : x)))} />
            <label className="check small">
              <input type="checkbox" checked={s.transferred} onChange={(e) => set("split", p.split.map((x, j) => (j === i ? { ...x, transferred: e.target.checked } : x)))} /> Passed on
            </label>
            <button type="button" className="button small ghost" onClick={() => set("split", p.split.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        <span className="split-tools">
          <button type="button" className="button small ghost" onClick={() => set("split", [...p.split, { member: "", share: 0, transferred: false }])}>
            <Plus size={14} /> Add person
          </button>
          {team.length > 0 && p.amount > 0 && (
            <button type="button" className="button small ghost" onClick={() => set("split", team.map((member) => ({ member, share: Math.floor((p.amount / team.length) * 100) / 100, transferred: false })))}>
              Split evenly across the team
            </button>
          )}
        </span>
        {p.amount > 0 && p.split.length > 0 && Math.abs(shared - p.amount) > 0.01 && (
          <p className="note warn small">
            Shares add up to {shared.toFixed(2)} of {p.amount.toFixed(2)} {p.currency}.
          </p>
        )}
      </div>
      {draft && (
        <div className="form-actions">
          <button className="button primary small" disabled={busy === "payout"}>
            {busy === "payout" ? <Loader2 className="spin" size={14} /> : <Check size={14} />} Save prize status
          </button>
          <button type="button" className="button ghost small" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      )}
    </form>
  );
}

function RetroCard({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const mounted = useMounted();
  const [draft, setDraft] = useState<{ wentWell: string; improve: string } | null>(null);
  const r = draft ?? { wentWell: h.retro?.wentWell ?? "", improve: h.retro?.improve ?? "" };
  const actions = (h.tickets ?? []).filter((t) => t.origin === "retro");
  const blank = { title: "", assignee: "", dueAt: "" };
  const [action, setAction] = useState(blank);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (await run("retro", () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body: { retro: draft } }))) setDraft(null);
  }
  async function addAction(e: FormEvent) {
    e.preventDefault();
    const sent = action;
    if (await run("retro-action", () => api<Saved>(`/api/hackathons/${h.id}/retro`, { body: sent }))) setAction((c) => (c === sent ? blank : c));
  }

  return (
    <div className="plan-block retro">
      <h3>
        <MessageSquareQuote size={15} aria-hidden /> Retro
      </h3>
      {h.retro && !draft && mounted && (
        <p className="muted small">
          Written by {h.retro.by || "someone"} on {formatDate(h.retro.at, false)}
        </p>
      )}
      <form onSubmit={save} className="rules-grid">
        <label className="field field-wide">
          <span>What went well</span>
          <textarea rows={3} maxLength={3000} value={r.wentWell} onChange={(e) => setDraft({ ...r, wentWell: e.target.value })} />
        </label>
        <label className="field field-wide">
          <span>What to change next time</span>
          <textarea rows={3} maxLength={3000} value={r.improve} onChange={(e) => setDraft({ ...r, improve: e.target.value })} />
        </label>
        {draft && (
          <div className="form-actions field-wide">
            <button className="button primary small" disabled={busy === "retro"}>
              {busy === "retro" ? <Loader2 className="spin" size={14} /> : <Check size={14} />} Save retro
            </button>
            <button type="button" className="button ghost small" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        )}
      </form>
      <h4>
        Action items{" "}
        <span className="muted small">
          {actions.length}/{MAX_RETRO_ACTIONS}: each needs a person and a date, and comes back at the next hackathon until done
        </span>
      </h4>
      {actions.length > 0 && (
        <ul className="retro-actions">
          {actions.map((t) => (
            <li key={t.id} className={t.status === "done" ? "done" : ""}>
              {t.status === "done" ? <Check size={14} aria-hidden /> : <RotateCcw size={14} aria-hidden />} #{t.number} {t.title}
              <span className="muted small">
                {" "}
                · {t.assignee}
                {mounted && t.dueAt ? ` · by ${formatDate(t.dueAt, false)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {actions.length < MAX_RETRO_ACTIONS && (
        <form className="retro-form" onSubmit={addAction}>
          <input aria-label="Action" required maxLength={300} placeholder="Next time we will…" value={action.title} onChange={(e) => setAction({ ...action, title: e.target.value })} />
          <PersonSelect label="Who" emptyLabel="Who?" value={action.assignee} onChange={(assignee) => setAction({ ...action, assignee })} />
          <input aria-label="By when" type="datetime-local" required value={toLocalInput(action.dueAt)} onChange={(e) => setAction({ ...action, dueAt: fromLocalInput(e.target.value) })} />
          <button className="button small outline" disabled={busy === "retro-action" || !action.title.trim() || !action.assignee || !action.dueAt}>
            {busy === "retro-action" ? <Loader2 className="spin" size={14} /> : <Plus size={14} />} Add action
          </button>
        </form>
      )}
    </div>
  );
}

/** Open retro actions from earlier hackathons, shown at the start of the next one so lessons are not lost. */
export function RetroReminders({ items }: { items: { hackathon: Pick<Hackathon, "id" | "name">; ticket: Ticket }[] }) {
  if (!items.length) return null;
  return (
    <section className="card ws-section retro-reminders" aria-labelledby="lessons-title">
      <h2 id="lessons-title">
        <RotateCcw size={16} aria-hidden /> Lessons from earlier hackathons
      </h2>
      <ul>
        {items.map(({ hackathon, ticket }) => (
          <li key={ticket.id}>
            <Link href={`/hackathons/${hackathon.id}`}>{hackathon.name}</Link>: {ticket.title}
            {ticket.assignee && <span className="muted small"> · {ticket.assignee}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
