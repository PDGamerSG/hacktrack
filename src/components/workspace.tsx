"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DragDropProvider, useDroppable } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { move } from "@dnd-kit/helpers";
import { ArrowLeft, Check, ExternalLink, FileText, FolderGit2, GripVertical, Link2, ListChecks, Loader2, Megaphone, Pencil, Plus, Sparkles, Ticket, Trash2, X } from "lucide-react";
import { api, formatDate, useMounted, useNow } from "@/lib/client";
import { countdown, DAY_MS, msLeft, phase, shortLeftLabel, startsInLabel, timeLeftLabel, type Hackathon } from "@/lib/model";
import { sourceName } from "@/lib/catalog-sources";
import { imageUrl } from "@/lib/images";
import { guessLinkKind, LINK_KINDS, linkText, STAGES, STARTER_STEPS, stepProgress, type HackathonLink, type LinkKind, type StageId, type Step } from "@/lib/workflow";
import { applyVote, isStale, sortTickets, TICKET_STATUSES, ticketCounts, type Ticket as TicketData } from "@/lib/tickets";
import { hackathonDays } from "@/lib/load";
import { ActivityPanel } from "./activity-panel";
import { CheckinPanel, CheckinBadge } from "./checkins-panel";
import { HackathonForm } from "./hackathon-form";
import { LinkCheckButton, LinkHealth } from "./link-health";
import { PlanPanel } from "./plan-panel";
import { ResultsPanel, RetroReminders } from "./results-panel";
import { PersonSelect } from "./team";
import { isVote, TicketCard, TicketForm, type TicketAct } from "./tickets";

export type Saved = { hackathon: Hackathon };

/** A hackathon's own page: countdown, workflow steps by stage, tickets, and saved links. */
export function Workspace({
  hackathon,
  serverNow,
  hasClaude,
  retroTickets,
}: {
  hackathon: Hackathon;
  serverNow: number;
  hasClaude: boolean;
  /** Open retro action items from other hackathons, shown at kickoff. */
  retroTickets: { hackathon: Pick<Hackathon, "id" | "name">; ticket: TicketData }[];
}) {
  // Local copy after a change. A fresh server copy (after "Edit details" saves) replaces it.
  const [local, setLocal] = useState<{ base: Hackathon; value: Hackathon } | null>(null);
  const h = local?.base === hackathon ? local.value : hackathon;
  const show = (value: Hackathon) => setLocal({ base: hackathon, value });

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const inFlight = useRef(0);

  /**
   * Sends one change. With `optimistic`, shows it at once. While several changes are in
   * flight, only the last reply is shown, so an earlier reply cannot undo a newer tick.
   */
  async function run(key: string, send: () => Promise<Saved>, optimistic?: Hackathon) {
    setBusy(key);
    setError("");
    if (optimistic) show(optimistic);
    inFlight.current++;
    try {
      const saved = (await send()).hackathon;
      if (inFlight.current === 1) show(saved);
      return true;
    } catch (e) {
      setError((e as Error).message);
      // Drop the local guess and reload what is really saved.
      setLocal(null);
      router.refresh();
      return false;
    } finally {
      inFlight.current--;
      setBusy((current) => (current === key ? "" : current));
    }
  }

  return (
    <>
      <Header h={h} serverNow={serverNow} hasClaude={hasClaude} busy={busy} run={run} />
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}
      <RetroReminders items={retroTickets} />
      <CheckinPanel h={h} busy={busy} run={run} serverNow={serverNow} />
      <PlanPanel h={h} busy={busy} run={run} serverNow={serverNow} hasClaude={hasClaude} />
      <Steps h={h} busy={busy} run={run} />
      <Tickets h={h} busy={busy} run={run} serverNow={serverNow} />
      <Links h={h} busy={busy} run={run} />
      <ResultsPanel h={h} busy={busy} run={run} serverNow={serverNow} />
      <ActivityPanel h={h} run={run} />
    </>
  );
}

export type Run = (key: string, send: () => Promise<Saved>, optimistic?: Hackathon) => Promise<boolean>;

function Header({ h, serverNow, hasClaude, busy, run }: { h: Hackathon; serverNow: number; hasClaude: boolean; busy: string; run: Run }) {
  const now = useNow(serverNow);
  const mounted = useMounted();
  const [editing, setEditing] = useState(false);
  const p = phase(h, now);
  const left = msLeft(h, now);
  const count = countdown(h, now);
  const tone = h.status === "submitted" ? "done" : p === "ended" ? "missed" : p === "upcoming" ? "upcoming" : left <= 2 * DAY_MS ? "urgent" : left <= 7 * DAY_MS ? "soon" : "later";
  const countText = count.to === "start" ? `Starts in ${startsInLabel(count.ms)}` : timeLeftLabel(left);
  const submitted = h.status === "submitted";

  return (
    <section className={`card ws-head tone-${tone}`} aria-label="Hackathon">
      <Link href="/timeline" className="back-link">
        <ArrowLeft size={15} aria-hidden /> Timeline
      </Link>
      <div className="ws-title">
        <div className="ws-name">
          <h1>{h.name}</h1>
          <span className="meta">
            {h.source !== "manual" && <span className="tag">{sourceName(h.source)}</span>}
            {p === "upcoming" && <span className="tag">Starting soon</span>}
            {p === "live" && <span className="tag live">Live</span>}
            {submitted && <span className="tag done">Submitted</span>}
            {p === "ended" && !submitted && <span className="tag missed">Not submitted</span>}
            <CheckinBadge h={h} now={now} mounted={mounted} />
          </span>
        </div>
        <p className="row-left" aria-label={countText} title={countText}>
          {count.to === "start" && <span className="row-left-pre">starts in</span>}
          <strong>{shortLeftLabel(count.ms)}</strong>
          {count.to === "end" && left > 0 && <span>left</span>}
        </p>
      </div>
      <div className="dates">
        {mounted && h.registerBy && <span>Register by {formatDate(h.registerBy)}</span>}
        <span>{mounted ? `Start ${formatDate(h.startAt)}` : " "}</span>
        <span>{mounted ? `Deadline ${formatDate(h.endAt)}` : ""}</span>
      </div>
      {(h.notes || h.notesImage) && !editing && (
        <div className="ws-notes">
          {h.notes && <p>{h.notes}</p>}
          {h.notesImage && (
            <a className="row-image" href={imageUrl(h.notesImage)} target="_blank" rel="noreferrer" title="Open the notes image">
              {/* eslint-disable-next-line @next/next/no-img-element -- private API image */}
              <img src={imageUrl(h.notesImage)} alt={`Notes image for ${h.name}`} loading="lazy" />
            </a>
          )}
        </div>
      )}
      <div className="ws-captain">
        <label>
          <span>Captain</span>
          <PersonSelect
            label="Captain"
            emptyLabel="Nobody yet"
            value={h.captain ?? ""}
            disabled={busy === "captain"}
            onChange={(captain) => run("captain", () => api<Saved>(`/api/hackathons/${h.id}/fields`, { method: "PATCH", body: { captain } }), { ...h, captain })}
          />
        </label>
        {!h.captain && <span className="muted small">One person answers for check-ins and the submission.</span>}
      </div>
      <div className="row-actions">
        <button
          className={`button small ${submitted ? "success" : "outline"}`}
          aria-pressed={submitted}
          disabled={busy === "status"}
          onClick={() =>
            run("status", () => api<Saved>(`/api/hackathons/${h.id}`, { method: "PATCH", body: { status: submitted ? "not_submitted" : "submitted" } }))
          }
        >
          <Check size={14} /> {submitted ? "Submitted" : "Mark submitted"}
        </button>
        <a className="button small outline" href={h.url} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Hackathon page
        </a>
        <button className="button small ghost" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          <Pencil size={14} /> {editing ? "Close" : "Edit details"}
        </button>
      </div>
      {editing && (
        <div className="edit">
          <HackathonForm existing={h} hasClaude={hasClaude} onDone={() => setEditing(false)} />
        </div>
      )}
    </section>
  );
}

type Arrangement = Record<StageId, string[]>;
const arrange = (steps: Step[]) => Object.fromEntries(STAGES.map((st) => [st.id, steps.filter((s) => s.stage === st.id).map((s) => s.id)])) as Arrangement;
const sameArrangement = (a: Arrangement, b: Arrangement) => STAGES.every((st) => a[st.id].join() === b[st.id].join());

function Steps({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const steps = h.steps ?? [];
  const { done, total } = stepProgress(steps);
  const base = `/api/hackathons/${h.id}/steps`;
  const saved = arrange(steps);
  // While a step is dragged, React owns the live order. dnd-kit would otherwise move the
  // element between lists by itself, and React then fails to remove it from the old one.
  const [dragged, setDragged] = useState<Arrangement | null>(null);
  const draggedRef = useRef<Arrangement | null>(null);
  const arrangement = dragged ?? saved;
  const setDrag = (next: Arrangement | null) => {
    draggedRef.current = next;
    setDragged(next);
  };
  const byId = new Map(steps.map((s) => [s.id, s]));

  const withStep = (id: string, change: (s: Step) => Step | null): Hackathon => ({
    ...h,
    steps: steps.flatMap((s) => {
      if (s.id !== id) return [s];
      const next = change(s);
      return next ? [next] : [];
    }),
  });

  const toggle = (s: Step) =>
    run(`step-${s.id}`, () => api<Saved>(`${base}/${s.id}`, { method: "PATCH", body: { done: !s.done } }), withStep(s.id, (x) => ({ ...x, done: !x.done })));
  const save = (s: Step, title: string, stage: StageId) => {
    const moved = stage !== s.stage;
    const optimistic = withStep(s.id, (x) => ({ ...x, title, stage }));
    // A step moved to another stage goes to the end of it, as the server does.
    if (moved) optimistic.steps = [...optimistic.steps!.filter((x) => x.id !== s.id), { ...s, title, stage }];
    return run(`step-${s.id}`, () => api<Saved>(`${base}/${s.id}`, { method: "PATCH", body: { title, stage } }), optimistic);
  };
  const remove = (s: Step) => run(`step-${s.id}`, () => api<Saved>(`${base}/${s.id}`, { method: "DELETE" }), withStep(s.id, () => null));
  const add = (stage: StageId, title: string) => run(`add-${stage}`, () => api<Saved>(base, { body: { title, stage } }));
  const addStarter = () => run("starter", () => api<Saved>(base, { body: { starter: true } }));

  function saveOrder(next: Arrangement) {
    if (sameArrangement(next, saved)) return;
    const optimistic: Hackathon = { ...h, steps: STAGES.flatMap((st) => next[st.id].map((id) => ({ ...byId.get(id)!, stage: st.id }))) };
    void run("order", () => api<Saved>(`${base}/order`, { method: "PUT", body: { order: next } }), optimistic);
  }

  return (
    <section className="card ws-section" aria-labelledby="steps-title">
      <div className="ws-section-head">
        <h2 id="steps-title">
          <ListChecks size={18} aria-hidden /> Workflow
        </h2>
        {total > 0 && (
          <p className="muted small">
            {done} of {total} done
          </p>
        )}
      </div>
      {total > 0 ? (
        <>
          <div className="progress" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
            <div style={{ width: `${(done / total) * 100}%` }} />
          </div>
          <p className="muted hint">Drag a step by its handle to reorder it or move it to another stage. The pencil also moves it.</p>
        </>
      ) : (
        <div className="ws-empty">
          <p className="muted">
            Break the hackathon into steps: plan it, design it, build it, then submit. Start from {STARTER_STEPS.length} suggested steps and change them, or add your own below.
          </p>
          <button className="button secondary small" onClick={addStarter} disabled={busy === "starter"}>
            {busy === "starter" ? <Loader2 className="spin" size={14} /> : <Sparkles size={14} />} Add suggested steps
          </button>
        </div>
      )}
      <DragDropProvider
        onDragStart={() => setDrag(saved)}
        onDragOver={(event) => {
          const current = draggedRef.current ?? saved;
          const next = move(current, event);
          if (next !== current) setDrag(next);
        }}
        onDragEnd={(event) => {
          // The live order already holds the drop: moving again here would undo the last swap.
          const current = draggedRef.current;
          setDrag(null);
          if (event.canceled || !current) return;
          saveOrder(current);
        }}
      >
        <div className="stages">
          {STAGES.map((stage) => {
            const list = arrangement[stage.id].map((id) => byId.get(id)!);
            const stageDone = list.filter((s) => s.done).length;
            return (
              <section key={stage.id} className={`stage${list.length && stageDone === list.length ? " complete" : ""}`} aria-labelledby={`stage-${stage.id}`}>
                <header>
                  <h3 id={`stage-${stage.id}`}>{stage.label}</h3>
                  {list.length > 0 && (
                    <span className="stage-count">
                      {stageDone}/{list.length}
                    </span>
                  )}
                </header>
                <p className="muted small">{stage.hint}</p>
                <StageList stage={stage.id}>
                  {list.map((s, index) => (
                    <StepItem
                      key={s.id}
                      s={s}
                      index={index}
                      busy={busy === `step-${s.id}`}
                      onToggle={() => toggle(s)}
                      onOwner={(owner) => run(`step-${s.id}`, () => api<Saved>(`${base}/${s.id}`, { method: "PATCH", body: { owner } }), withStep(s.id, (x) => ({ ...x, owner })))}
                      onSave={(title, st) => save(s, title, st)}
                      onRemove={() => remove(s)}
                    />
                  ))}
                </StageList>
                <AddLine label={`Add a ${stage.label.toLowerCase()} step`} busy={busy === `add-${stage.id}`} onAdd={(title) => add(stage.id, title)} />
              </section>
            );
          })}
        </div>
      </DragDropProvider>
    </section>
  );
}

/** A stage's list. It is also a drop zone, so a step can be dragged into an empty stage. */
function StageList({ stage, children }: { stage: StageId; children: React.ReactNode }) {
  const { ref, isDropTarget } = useDroppable({ id: stage, type: "stage", accept: "step", collisionPriority: 1 });
  return (
    <ul ref={ref} className={`step-list${isDropTarget ? " drop-target" : ""}`}>
      {children}
    </ul>
  );
}

function StepItem({
  s,
  index,
  busy,
  onToggle,
  onOwner,
  onSave,
  onRemove,
}: {
  s: Step;
  index: number;
  busy: boolean;
  onToggle: () => void;
  onOwner: (owner: string) => void;
  onSave: (title: string, stage: StageId) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState<{ title: string; stage: StageId } | null>(null);
  const { ref, handleRef, isDragSource } = useSortable({ id: s.id, index, group: s.stage, type: "step", accept: "step", disabled: draft !== null });

  function finish(save: boolean) {
    if (save && draft) {
      const title = draft.title.trim();
      if (title && (title !== s.title || draft.stage !== s.stage)) onSave(title, draft.stage);
    }
    setDraft(null);
  }

  return (
    <li ref={ref} className={`step${s.done ? " done" : ""}${isDragSource ? " dragging" : ""}`} aria-busy={busy}>
      {draft === null ? (
        <>
          <button ref={handleRef} type="button" className="drag-handle step-handle" aria-label={`Move “${s.title}”`} title="Drag to move">
            <GripVertical size={14} aria-hidden />
          </button>
          <label className="step-check">
            <input type="checkbox" checked={s.done} onChange={onToggle} />
            <span>{s.title}</span>
          </label>
          <PersonSelect className={`step-owner${s.owner ? " set" : ""}`} label={`Who owns “${s.title}”`} emptyLabel="No owner" value={s.owner ?? ""} disabled={busy} onChange={onOwner} />
          <span className="step-tools">
            <button className="icon-button" aria-label={`Edit “${s.title}”`} title="Rename or move to another stage" onClick={() => setDraft({ title: s.title, stage: s.stage })}>
              <Pencil size={14} />
            </button>
            <button className="icon-button danger" aria-label={`Delete “${s.title}”`} onClick={onRemove}>
              <Trash2 size={14} />
            </button>
          </span>
        </>
      ) : (
        <form
          className="step-edit"
          onSubmit={(e) => {
            e.preventDefault();
            finish(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") finish(false);
          }}
        >
          <input autoFocus aria-label="Step" value={draft.title} maxLength={300} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <select aria-label="Stage" value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value as StageId })}>
            {STAGES.map((st) => (
              <option key={st.id} value={st.id}>
                {st.label}
              </option>
            ))}
          </select>
          <span className="step-edit-actions">
            <button className="icon-button" aria-label="Save" disabled={!draft.title.trim()}>
              <Check size={15} />
            </button>
            <button type="button" className="icon-button" aria-label="Cancel" onClick={() => finish(false)}>
              <X size={15} />
            </button>
          </span>
        </form>
      )}
    </li>
  );
}

function AddLine({ label, busy, onAdd }: { label: string; busy: boolean; onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    // Clear for the next step, unless something new was typed while this one saved.
    if (await onAdd(text)) setTitle((current) => (current === title ? "" : current));
  }
  return (
    <form className="add-line" onSubmit={submit}>
      <input aria-label={label} placeholder={`${label}…`} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
      <button className="icon-button" aria-label={label} disabled={busy || !title.trim()}>
        {busy ? <Loader2 className="spin" size={15} /> : <Plus size={15} />}
      </button>
    </form>
  );
}

function Tickets({ h, busy, run, serverNow }: { h: Hackathon; busy: string; run: Run; serverNow: number }) {
  const now = useNow(serverNow);
  const tickets = h.tickets ?? [];
  const base = `/api/hackathons/${h.id}/tickets`;
  const counts = ticketCounts(tickets);
  const [showDone, setShowDone] = useState(false);

  const act: TicketAct = (t, change) => {
    if (change === "delete")
      return run(`ticket-${t.id}`, () => api<Saved>(`${base}/${t.id}`, { method: "DELETE" }), { ...h, tickets: tickets.filter((x) => x.id !== t.id) });
    if (isVote(change)) {
      const voted = applyVote(t, change.voter, change.vote, change.name, new Date().toISOString());
      return run(`ticket-${t.id}`, () => api<Saved>(`${base}/${t.id}/vote`, { method: "PUT", body: { voter: change.voter, value: change.vote, name: change.name } }), {
        ...h,
        tickets: tickets.map((x) => (x.id === t.id ? voted : x)),
      });
    }
    return run(`ticket-${t.id}`, () => api<Saved>(`${base}/${t.id}`, { method: "PATCH", body: change }), {
      ...h,
      tickets: tickets.map((x) => (x.id === t.id ? { ...x, ...change } : x)),
    });
  };

  const sorted = sortTickets(tickets, now);
  const days = hackathonDays(h);
  const columns = TICKET_STATUSES.map((s) => ({ ...s, list: sorted.filter((t) => t.status === s.id) }));

  return (
    <section className="card ws-section" aria-labelledby="tickets-title">
      <div className="ws-section-head">
        <h2 id="tickets-title">
          <Ticket size={18} aria-hidden /> Tickets
        </h2>
        <p className="muted small">
          {tickets.length === 0
            ? "None yet"
            : `${counts.open} open${counts.unassigned ? ` · ${counts.unassigned} for anyone` : ""} · ${counts.done} done`}
          {" · "}
          <Link href={`/tasks?hackathon=${h.id}`}>See in Tasks</Link>
        </p>
      </div>
      <p className="muted small">
        Anything the team has to do for this project. Leave “Who” empty and anyone can take it.
      </p>
      <TicketForm
        compact
        submitLabel="Add ticket"
        busy={busy === "add-ticket"}
        onSubmit={(values) => run("add-ticket", () => api<Saved>(base, { body: values }))}
      />
      {tickets.length > 0 && (
        <div className="ticket-board">
          {columns.map((col) => {
            const hidden = col.id === "done" && !showDone && col.list.length > 3;
            const list = hidden ? col.list.slice(0, 3) : col.list;
            return (
              <section key={col.id} className={`ticket-column column-${col.id}`} aria-label={col.label}>
                <header>
                  <h3>{col.label}</h3>
                  <span className="stage-count">{col.list.length}</span>
                </header>
                {col.list.length === 0 ? (
                  <p className="muted small column-empty">{col.id === "todo" ? "Nothing waiting." : col.id === "doing" ? "Nobody is on anything." : "Nothing done yet."}</p>
                ) : (
                  <ul className="ticket-list">
                    {list.map((t) => (
                      <TicketCard key={t.id} ticket={t} busy={busy === `ticket-${t.id}`} act={act} now={now} stale={isStale(t, days, now)} />
                    ))}
                  </ul>
                )}
                {col.id === "done" && col.list.length > 3 && (
                  <button className="button small ghost" onClick={() => setShowDone((v) => !v)}>
                    {showDone ? "Show fewer" : `Show all ${col.list.length}`}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

const KIND_ICON: Record<LinkKind, typeof Link2> = { repo: FolderGit2, post: Megaphone, doc: FileText, other: Link2 };

function Links({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  const links = h.links ?? [];
  const base = `/api/hackathons/${h.id}/links`;
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [chosenKind, setChosenKind] = useState<LinkKind | null>(null);
  const kind = chosenKind ?? guessLinkKind(url);

  async function add(e: FormEvent) {
    e.preventDefault();
    const sent = { url, label };
    const saved = await run("add-link", () => api<Saved>(base, { body: { url: url.trim(), kind, label: label.trim() } }));
    // Clear for the next link, unless something new was typed while this one saved.
    if (saved) {
      setUrl((current) => (current === sent.url ? "" : current));
      setLabel((current) => (current === sent.label ? "" : current));
      setChosenKind(null);
    }
  }

  const remove = (l: HackathonLink) => {
    if (!confirm(`Remove “${linkText(l)}” from ${h.name}? This removes it for everyone.`)) return;
    void run(`link-${l.id}`, () => api<Saved>(`${base}/${l.id}`, { method: "DELETE" }), { ...h, links: links.filter((x) => x.id !== l.id) });
  };

  const update = (l: HackathonLink, patch: Pick<HackathonLink, "url" | "kind" | "label">) =>
    run(`link-${l.id}`, () => api<Saved>(`${base}/${l.id}`, { method: "PATCH", body: patch }), {
      ...h,
      links: links.map((x) => (x.id === l.id ? { ...x, ...patch } : x)),
    });

  return (
    <section className="card ws-section" aria-labelledby="links-title">
      <div className="ws-section-head">
        <h2 id="links-title">
          <Link2 size={18} aria-hidden /> Links
        </h2>
        {links.length > 0 && (
          <p className="muted small">
            {links.length} saved <LinkCheckButton h={h} busy={busy} run={run} />
          </p>
        )}
      </div>
      <form className="link-form" onSubmit={add}>
        <label className="field link-url">
          <span>Link</span>
          <input type="url" inputMode="url" placeholder="https://github.com/team/project" value={url} onChange={(e) => setUrl(e.target.value)} required />
        </label>
        <label className="field">
          <span>Type</span>
          <KindSelect value={kind} onChange={setChosenKind} />
        </label>
        <label className="field">
          <span>
            Name <small>optional</small>
          </span>
          <input placeholder="e.g. Demo video" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <button className="button primary link-add" disabled={busy === "add-link" || !url.trim()}>
          {busy === "add-link" ? <Loader2 className="spin" size={16} /> : <Plus size={16} />} Add link
        </button>
      </form>

      {links.length === 0 ? (
        <p className="muted small">Save the code repository, posts about the project and the submission documents here, so the whole team finds them in one place.</p>
      ) : (
        <div className="link-groups">
          {LINK_KINDS.map((k) => {
            const group = links.filter((l) => l.kind === k.id);
            if (!group.length) return null;
            const Icon = KIND_ICON[k.id];
            return (
              <section key={k.id} className="link-group" aria-label={k.plural}>
                <h3>
                  <Icon size={15} aria-hidden /> {k.plural}
                </h3>
                <ul>
                  {group.map((l) => (
                    <LinkItem key={l.id} link={l} busy={busy === `link-${l.id}`} onSave={(patch) => update(l, patch)} onRemove={() => remove(l)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

function KindSelect({ value, onChange }: { value: LinkKind; onChange: (kind: LinkKind) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as LinkKind)}>
      {LINK_KINDS.map((k) => (
        <option key={k.id} value={k.id}>
          {k.label}
        </option>
      ))}
    </select>
  );
}

function LinkItem({
  link,
  busy,
  onSave,
  onRemove,
}: {
  link: HackathonLink;
  busy: boolean;
  onSave: (patch: Pick<HackathonLink, "url" | "kind" | "label">) => Promise<boolean>;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState<Pick<HackathonLink, "url" | "kind" | "label"> | null>(null);

  if (draft)
    return (
      <li className="link-item editing">
        <form
          className="link-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSave({ url: draft.url.trim(), kind: draft.kind, label: draft.label.trim() })) setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setDraft(null);
          }}
        >
          <label className="field link-url">
            <span>Link</span>
            <input type="url" required autoFocus value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          </label>
          <label className="field">
            <span>Type</span>
            <KindSelect value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} />
          </label>
          <label className="field">
            <span>
              Name <small>optional</small>
            </span>
            <input maxLength={200} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
          </label>
          <span className="link-edit-actions">
            <button className="button primary small" disabled={busy || !draft.url.trim()}>
              {busy ? <Loader2 className="spin" size={14} /> : <Check size={14} />} Save
            </button>
            <button type="button" className="button ghost small" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </span>
        </form>
      </li>
    );

  return (
    <li className="link-item" aria-busy={busy}>
      <a href={link.url} target="_blank" rel="noreferrer">
        <span className="link-text">{linkText(link)}</span>
        {link.label && <span className="link-url-text">{link.url.replace(/^https?:\/\/(www\.)?/, "")}</span>}
      </a>
      <LinkHealth check={link.check} />
      <button className="icon-button" aria-label={`Edit ${linkText(link)}`} onClick={() => setDraft({ url: link.url, kind: link.kind, label: link.label })}>
        <Pencil size={14} />
      </button>
      <button className="icon-button danger" aria-label={`Remove ${linkText(link)}`} onClick={onRemove}>
        <Trash2 size={14} />
      </button>
    </li>
  );
}
