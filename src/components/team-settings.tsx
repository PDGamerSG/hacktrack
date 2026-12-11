"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CalendarDays, Check, Loader2, Mail, MessageCircle, Pencil, Plus, RefreshCw, Send, Trash2, Users, X } from "lucide-react";
import { api } from "@/lib/client";
import type { Member } from "@/lib/team";
import { saveMe, useMe, useTeam } from "./team";

/** The team list. Everyone picks their own name from it at the top of the page. */
export function TeamCard() {
  const team = useTeam();
  const me = useMe();
  const router = useRouter();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string; email: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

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

  async function add(e: FormEvent) {
    e.preventDefault();
    const sent = name.trim();
    if (!sent) return;
    let added: Member | undefined;
    const ok = await send("add", async () => {
      added = (await api<{ member: Member }>("/api/team", { body: { name: sent } })).member;
    });
    if (!ok) return;
    setName((current) => (current.trim() === sent ? "" : current));
    // The first person added on a device is usually the one adding.
    if (!me && added && team.length === 0) saveMe(added.id);
  }

  return (
    <section className="card" id="team">
      <h2>
        <Users size={18} /> Team
      </h2>
      <p className="muted">
        The people who use Hacktrack. Each person picks their name under “You are” at the top of the page; tickets, steps, check-ins and the history then carry it. It is not a login: anyone can pick any name. Add an email to get the reminder emails.
      </p>
      {team.length > 0 && (
        <ul className="team-list">
          {team.map((m) =>
            editing?.id === m.id ? (
              <li key={m.id}>
                <form
                  className="team-edit"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await send(`edit-${m.id}`, () => api(`/api/team/${m.id}`, { method: "PATCH", body: { name: editing.name, email: editing.email } }))) setEditing(null);
                  }}
                >
                  <input autoFocus aria-label="Name" maxLength={80} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                  <input type="email" aria-label="Email for reminders" placeholder="Email for reminders (optional)" maxLength={200} value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
                  <button className="icon-button" aria-label="Save" disabled={!editing.name.trim() || busy === `edit-${m.id}`}>
                    <Check size={15} />
                  </button>
                  <button type="button" className="icon-button" aria-label="Cancel" onClick={() => setEditing(null)}>
                    <X size={15} />
                  </button>
                </form>
              </li>
            ) : (
              <li key={m.id}>
                <span className="team-name">
                  {m.name}
                  {me?.id === m.id && <span className="tag live">You</span>}
                  {m.email && (
                    <span className="team-email" title="Gets reminder emails">
                      <Mail size={12} /> {m.email}
                    </span>
                  )}
                </span>
                <button className="icon-button" aria-label={`Edit ${m.name}`} title="Name (renames them everywhere) and email" onClick={() => setEditing({ id: m.id, name: m.name, email: m.email ?? "" })}>
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-button danger"
                  aria-label={`Remove ${m.name}`}
                  disabled={busy === `remove-${m.id}`}
                  onClick={() => {
                    if (confirm(`Take ${m.name} off the team list? Their name stays on what they already did.`)) void send(`remove-${m.id}`, () => api(`/api/team/${m.id}`, { method: "DELETE" }));
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      <form className="url-row" onSubmit={add}>
        <input aria-label="Name" placeholder="Add a person" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="button primary" disabled={busy === "add" || !name.trim()}>
          {busy === "add" ? <Loader2 className="spin" size={16} /> : <Plus size={16} />} Add
        </button>
      </form>
      {error && <p className="note error">{error}</p>}
    </section>
  );
}

/** The daily digest in the team's Discord channel: what needs someone today. */
export function DiscordCard({ initial }: { initial: { hasWebhook: boolean; webhookHint: string } }) {
  const [state, setState] = useState(initial);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  async function call(key: string, request: () => Promise<void>) {
    setBusy(key);
    setMsg("");
    try {
      await request();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const save = (value: string) =>
    call("save", async () => {
      setState(await api("/api/settings/discord", { method: "PUT", body: { url: value } }));
      setUrl("");
      setMsg(value ? "Saved. The digest posts there once a day when something needs attention." : "Removed.");
    });

  return (
    <section className="card">
      <h2>
        <MessageCircle size={18} /> Discord digest
      </h2>
      <p className="muted">
        Once a day, Hacktrack posts what needs someone: missing check-ins, late checkpoints, deadlines with open tickets, stale tickets and unpaid prizes. In Discord: channel settings → Integrations → Webhooks → New webhook → Copy URL.
      </p>
      <p>Status: {state.hasWebhook ? `connected (${state.webhookHint})` : "not set"}</p>
      <form
        className="url-row"
        onSubmit={(e) => {
          e.preventDefault();
          void save(url);
        }}
      >
        <input type="url" autoComplete="off" placeholder="https://discord.com/api/webhooks/…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Discord webhook" />
        <button className="button primary" disabled={busy === "save" || !url}>
          Save
        </button>
        {state.hasWebhook && (
          <>
            <button
              type="button"
              className="button secondary"
              disabled={busy === "test"}
              onClick={() =>
                call("test", async () => {
                  const r = await api<{ lines: number }>("/api/settings/discord", { method: "POST" });
                  setMsg(r.lines ? `Sent today's digest (${r.lines} item${r.lines === 1 ? "" : "s"}).` : "Sent a test message. Nothing needs attention today.");
                })
              }
            >
              {busy === "test" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send test
            </button>
            <button type="button" className="button ghost" onClick={() => save("")} disabled={busy === "save"}>
              Remove
            </button>
          </>
        )}
      </form>
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}

type CalendarStatus = { configured: false } | { configured: true; calendarId: string; serviceAccount: string };

/** Google Calendar sync and reminder emails: both are set up with environment variables in Vercel. */
export function CalendarEmailCard({ calendar, email }: { calendar: CalendarStatus; email: { configured: boolean; from: string; recipients: number } }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  async function call(key: string, request: () => Promise<string>) {
    setBusy(key);
    setMsg("");
    try {
      setMsg(await request());
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="card">
      <h2>
        <CalendarDays size={18} /> Calendar and email
      </h2>
      <p className="muted">
        Each hackathon goes on a shared Google Calendar: the deadline, the event window and the registration close. The daily email goes to everyone on the team list with an email address: deadlines 7, 2 and 1 days ahead, starts, registration closes, missing check-ins and tickets due within a day.
      </p>
      <p>
        Google Calendar:{" "}
        {calendar.configured ? (
          <>
            connected <span className="muted">({calendar.calendarId})</span>
          </>
        ) : (
          <span className="muted">not set up. Add GOOGLE_CALENDAR_ID and GOOGLE_SERVICE_ACCOUNT_JSON in Vercel.</span>
        )}
      </p>
      <p>
        Email:{" "}
        {email.configured ? (
          <>
            on, from {email.from} to {email.recipients} {email.recipients === 1 ? "person" : "people"}
          </>
        ) : (
          <span className="muted">not set up. Add RESEND_API_KEY (and EMAIL_FROM) in Vercel.</span>
        )}
      </p>
      <div className="url-row">
        <button
          type="button"
          className="button secondary"
          disabled={!calendar.configured || busy === "sync"}
          onClick={() =>
            call("sync", async () => {
              const r = await api<{ synced: number; failed: number; errors: string[] }>("/api/calendar/sync", { method: "POST" });
              return r.failed ? `Synced ${r.synced}, ${r.failed} failed: ${r.errors.join("; ")}` : `Synced ${r.synced} hackathon${r.synced === 1 ? "" : "s"} to the calendar.`;
            })
          }
        >
          {busy === "sync" ? <Loader2 className="spin" size={16} /> : <RefreshCw size={16} />} Sync calendar now
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={!email.configured || !email.recipients || busy === "email"}
          onClick={() =>
            call("email", async () => {
              const r = await api<{ to: number; items: number }>("/api/settings/email", { method: "POST" });
              return `Sent to ${r.to} ${r.to === 1 ? "person" : "people"}${r.items ? ` with today's ${r.items} reminder${r.items === 1 ? "" : "s"}` : " (a test: nothing is coming up today)"}.`;
            })
          }
        >
          {busy === "email" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Send a test email
        </button>
      </div>
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}
