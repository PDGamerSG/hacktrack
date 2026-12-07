"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { api, fromLocalInput, toLocalInput } from "@/lib/client";
import type { Hackathon, ReminderDays } from "@/lib/model";

interface Props {
  /** Edit an existing hackathon instead of adding one. */
  existing?: Hackathon;
  initialUrl?: string;
  hasClaude: boolean;
  onDone?: () => void;
}

interface Enriched {
  name: string;
  startAt: string;
  endAt: string;
  notes: string;
  source: string;
  via: "catalog" | "claude" | "page" | "none";
  warning: string;
}

const viaText = { catalog: "Filled from the saved listing.", claude: "Filled by Claude. Check the dates.", page: "Filled from the page.", none: "" };

export function HackathonForm({ existing, initialUrl = "", hasClaude, onDone }: Props) {
  const router = useRouter();
  const [url, setUrl] = useState(existing?.url ?? initialUrl);
  const [name, setName] = useState(existing?.name ?? "");
  const [startAt, setStartAt] = useState(toLocalInput(existing?.startAt ?? ""));
  const [endAt, setEndAt] = useState(toLocalInput(existing?.endAt ?? ""));
  const [remind, setRemind] = useState<ReminderDays>(existing?.remindEveryDays ?? 3);
  const [submitted, setSubmitted] = useState(existing?.status === "submitted");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [source, setSource] = useState(existing?.source ?? "manual");
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const autoFilled = useRef(false);

  async function autofill(link = url) {
    if (!/^https?:\/\/\S+\.\S+/.test(link.trim())) {
      setMessage({ kind: "error", text: "Paste a full hackathon link first (https://…)." });
      return;
    }
    setFilling(true);
    setMessage(null);
    try {
      const data = await api<Enriched>("/api/enrich", { body: { url: link.trim() } });
      if (data.name) setName(data.name);
      if (data.startAt) setStartAt(toLocalInput(data.startAt));
      if (data.endAt) setEndAt(toLocalInput(data.endAt));
      if (data.notes) setNotes(data.notes);
      setSource(data.source);
      setMessage(data.warning ? { kind: "warn", text: data.warning } : { kind: "ok", text: viaText[data.via] });
    } catch (error) {
      setMessage({ kind: "error", text: `${(error as Error).message} Enter the details by hand.` });
    } finally {
      setFilling(false);
    }
  }

  useEffect(() => {
    if (initialUrl && !existing && !autoFilled.current) {
      autoFilled.current = true;
      void autofill(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    const body = {
      url: url.trim(),
      name,
      startAt: fromLocalInput(startAt),
      endAt: fromLocalInput(endAt),
      remindEveryDays: remind,
      status: submitted ? "submitted" : "not_submitted",
      notes,
      source,
    };
    try {
      if (existing) await api(`/api/hackathons/${existing.id}`, { method: "PATCH", body });
      else await api("/api/hackathons", { body });
      if (!existing) {
        setUrl(""); setName(""); setStartAt(""); setEndAt(""); setNotes(""); setSubmitted(false); setSource("manual");
        setMessage({ kind: "ok", text: `Added “${body.name}”. It is on the timeline.` });
      }
      router.refresh();
      onDone?.();
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <label className="field field-wide">
        <span>Hackathon link</span>
        <div className="url-row">
          <input
            type="url"
            required
            placeholder="https://something.devpost.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text").trim();
              if (!existing && /^https?:\/\//.test(pasted)) setTimeout(() => autofill(pasted), 0);
            }}
          />
          <button type="button" className="button secondary" onClick={() => autofill()} disabled={filling}>
            {filling ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />}
            {filling ? "Reading…" : "Auto-fill"}
          </button>
        </div>
        <small>{hasClaude ? "Auto-fill reads the page with Claude." : "Auto-fill uses saved listings and page data. Add a Claude API key in Settings for better results."}</small>
      </label>

      <label className="field field-wide">
        <span>Name</span>
        <input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hackathon name" />
      </label>

      <label className="field">
        <span>Starts</span>
        <input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
      </label>
      <label className="field">
        <span>Ends (submission deadline)</span>
        <input type="datetime-local" required value={endAt} onChange={(e) => setEndAt(e.target.value)} />
      </label>

      <label className="field">
        <span>Remind me</span>
        <select value={remind} onChange={(e) => setRemind(Number(e.target.value) as ReminderDays)}>
          <option value={1}>Every day</option>
          <option value={2}>Every 2 days</option>
          <option value={3}>Every 3 days</option>
          <option value={7}>Every 7 days</option>
          <option value={0}>Off</option>
        </select>
      </label>
      <label className="field check">
        <input type="checkbox" checked={submitted} onChange={(e) => setSubmitted(e.target.checked)} />
        <span>Already submitted</span>
      </label>

      <label className="field field-wide">
        <span>Notes</span>
        <textarea rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Theme, prizes, team…" />
      </label>

      <div className="form-actions field-wide">
        <button className="button primary" disabled={saving || filling}>
          {saving && <Loader2 className="spin" size={16} />}
          {existing ? "Save changes" : "Add hackathon"}
        </button>
        {existing && (
          <button type="button" className="button ghost" onClick={onDone}>
            Cancel
          </button>
        )}
        {message && <p className={`note ${message.kind}`} role="status">{message.text}</p>}
      </div>
    </form>
  );
}
