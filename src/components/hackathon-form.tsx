"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Loader2, Sparkles, X } from "lucide-react";
import { api, fromLocalInput, shrinkImage, toLocalInput, uploadImage } from "@/lib/client";
import { imageUrl } from "@/lib/images";
import type { Hackathon, ReminderDays } from "@/lib/model";

interface Props {
  /** Edit an existing hackathon instead of adding one. */
  existing?: Hackathon;
  initialUrl?: string;
  hasAi: boolean;
  onDone?: () => void;
}

interface Enriched {
  name: string;
  startAt: string;
  endAt: string;
  registerBy: string;
  notes: string;
  source: string;
  via: "catalog" | "ai" | "page" | "none";
  by?: string;
  warning: string;
}

/** The notes picture: one already saved, or one picked here and not uploaded yet. */
type NotesImage = { kind: "saved"; id: string } | { kind: "new"; blob: Blob; preview: string } | null;

/** "now": already running, the countdown is to the deadline. "later": starts on a set day, the countdown is to the start first. */
type When = "now" | "later";
const startsLater = (startIso: string) => Boolean(startIso) && Date.parse(startIso) > Date.now();

const viaText = (r: { via: "catalog" | "ai" | "page" | "none"; by?: string }) =>
  ({ catalog: "Filled from the saved listing.", ai: `Filled by ${r.by || "AI"}. Check the dates.`, page: "Filled from the page.", none: "" })[r.via];

export function HackathonForm({ existing, initialUrl = "", hasAi, onDone }: Props) {
  const router = useRouter();
  const [url, setUrl] = useState(existing?.url ?? initialUrl);
  const [name, setName] = useState(existing?.name ?? "");
  const [startAt, setStartAt] = useState(toLocalInput(existing?.startAt ?? ""));
  const [endAt, setEndAt] = useState(toLocalInput(existing?.endAt ?? ""));
  const [registerBy, setRegisterBy] = useState(toLocalInput(existing?.registerBy ?? ""));
  const [when, setWhen] = useState<When>(existing && (startsLater(existing.startAt) || existing.registerBy) ? "later" : "now");
  const [remind, setRemind] = useState<ReminderDays>(existing?.remindEveryDays ?? 3);
  const [submitted, setSubmitted] = useState(existing?.status === "submitted");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [source, setSource] = useState(existing?.source ?? "manual");
  const [image, setImage] = useState<NotesImage>(existing?.notesImage ? { kind: "saved", id: existing.notesImage } : null);
  const [preparing, setPreparing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const autoFilled = useRef(false);
  const formId = useId();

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
      if (data.registerBy) setRegisterBy(toLocalInput(data.registerBy));
      if (startsLater(data.startAt) || data.registerBy) setWhen("later");
      if (data.notes) setNotes(data.notes);
      setSource(data.source);
      setMessage(data.warning ? { kind: "warn", text: data.warning } : { kind: "ok", text: viaText(data) });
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

  // Free the preview's object URL when the picture changes or the form goes away.
  useEffect(() => {
    if (image?.kind !== "new") return;
    return () => URL.revokeObjectURL(image.preview);
  }, [image]);

  async function pickImage(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage({ kind: "error", text: "Choose an image file." });
      return;
    }
    setPreparing(true);
    setMessage(null);
    try {
      const blob = await shrinkImage(file);
      setImage({ kind: "new", blob, preview: URL.createObjectURL(blob) });
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
    } finally {
      setPreparing(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    let uploaded = "";
    try {
      if (image?.kind === "new") uploaded = await uploadImage(image.blob);
    } catch (error) {
      setMessage({ kind: "error", text: (error as Error).message });
      setSaving(false);
      return;
    }
    const body = {
      url: url.trim(),
      name,
      startAt: fromLocalInput(startAt),
      endAt: fromLocalInput(endAt),
      registerBy: when === "later" ? fromLocalInput(registerBy) : "",
      remindEveryDays: remind,
      status: submitted ? "submitted" : "not_submitted",
      notes,
      notesImage: uploaded || (image?.kind === "saved" ? image.id : ""),
      source,
    };
    try {
      if (existing) await api(`/api/hackathons/${existing.id}`, { method: "PATCH", body });
      else await api("/api/hackathons", { body });
      if (uploaded) setImage({ kind: "saved", id: uploaded });
      if (!existing) {
        setUrl(""); setName(""); setStartAt(""); setEndAt(""); setRegisterBy(""); setWhen("now"); setNotes(""); setSubmitted(false); setSource("manual"); setImage(null);
        setMessage({ kind: "ok", text: `Added “${body.name}”. It is on the timeline.` });
      }
      router.refresh();
      onDone?.();
    } catch (error) {
      // The upload is not attached to anything. Remove it; the picked picture stays for a retry.
      if (uploaded) void api(`/api/images/${uploaded}`, { method: "DELETE" }).catch(() => {});
      setMessage({ kind: "error", text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const previewSrc = image?.kind === "new" ? image.preview : image ? imageUrl(image.id) : "";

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
        <small>{hasAi ? "Auto-fill reads the page with your AI service." : "Auto-fill uses saved listings and page data. Add an AI key in Settings (Claude, ChatGPT, Gemini or others) for better results."}</small>
      </label>

      <label className="field field-wide">
        <span>Name</span>
        <input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hackathon name" />
      </label>

      <fieldset className="field field-wide when">
        <legend>When does it run?</legend>
        <div className="segmented" role="radiogroup">
          <label>
            <input type="radio" name={`${formId}-when`} value="now" checked={when === "now"} onChange={() => setWhen("now")} />
            <span>Running now</span>
          </label>
          <label>
            <input type="radio" name={`${formId}-when`} value="later" checked={when === "later"} onChange={() => setWhen("later")} />
            <span>Starts later</span>
          </label>
        </div>
        <small>
          {when === "later"
            ? "The card counts down to the start. From the start day it counts the days left to the deadline."
            : "The card counts the days left to the deadline."}
        </small>
      </fieldset>

      <label className="field">
        <span>{when === "later" ? "Hackathon starts" : "Started (optional)"}</span>
        <input type="datetime-local" required={when === "later"} value={startAt} onChange={(e) => setStartAt(e.target.value)} />
      </label>
      <label className="field">
        <span>Ends (submission deadline)</span>
        <input type="datetime-local" required value={endAt} onChange={(e) => setEndAt(e.target.value)} />
      </label>
      {when === "later" && (
        <label className="field">
          <span>Registration closes (optional)</span>
          <input type="datetime-local" value={registerBy} onChange={(e) => setRegisterBy(e.target.value)} />
        </label>
      )}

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

      <div className="field field-wide">
        <label htmlFor={`${formId}-notes`}>Notes</label>
        <textarea
          id={`${formId}-notes`}
          rows={3}
          maxLength={4000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onPaste={(e) => {
            const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
            if (!file) return;
            e.preventDefault();
            void pickImage(file);
          }}
          placeholder="Theme, prizes, team…"
        />
        <div className="notes-image">
          {previewSrc && (
            <div className="image-preview">
              <a href={previewSrc} target="_blank" rel="noreferrer" title="Open the full image">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview or private API image */}
                <img src={previewSrc} alt="Image attached to the notes" />
              </a>
              <button type="button" className="icon-button remove-image" aria-label="Remove image" onClick={() => setImage(null)} disabled={saving}>
                <X size={15} />
              </button>
            </div>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(e) => void pickImage(e.target.files?.[0])}
          />
          <button type="button" className="button ghost small" onClick={() => fileInput.current?.click()} disabled={preparing || saving}>
            {preparing ? <Loader2 className="spin" size={15} /> : <ImagePlus size={15} />}
            {preparing ? "Preparing…" : image ? "Replace image" : "Add image"}
          </button>
          <small>{image?.kind === "new" ? `Uploads when you ${existing ? "save" : "add the hackathon"}.` : "PNG, JPEG, WebP or GIF. You can also paste an image into the notes."}</small>
        </div>
      </div>

      <div className="form-actions field-wide">
        <button className="button primary" disabled={saving || filling || preparing}>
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
