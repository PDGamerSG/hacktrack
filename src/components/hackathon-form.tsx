"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Loader2, Sparkles, Trash2 } from "lucide-react";
import { api, fromLocalInput, shrinkImage, toLocalInput, uploadImage } from "@/lib/client";
import { imageUrl } from "@/lib/images";
import type { Hackathon, ReminderDays } from "@/lib/model";
import { ImageLightbox } from "./image-lightbox";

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
  const [dragging, setDragging] = useState(false);
  // dragenter and dragleave fire for every child, so count them to know when the drag really left.
  const dragDepth = useRef(0);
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

  // A file dropped beside the drop zone would make the browser leave the page and lose the form.
  useEffect(() => {
    const keep = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  const carriesFiles = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");
  const dropHandlers = {
    onDragEnter(event: React.DragEvent) {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver(event: React.DragEvent) {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave(event: React.DragEvent) {
      if (!carriesFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop(event: React.DragEvent) {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (saving || preparing) return;
      const files = Array.from(event.dataTransfer.files);
      const file = files.find((f) => f.type.startsWith("image/"));
      if (!file && files.length) {
        setMessage({ kind: "error", text: "Drop an image file (PNG, JPEG, WebP or GIF)." });
        return;
      }
      void pickImage(file);
    },
  };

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

      <div className={`field field-wide notes-field${dragging ? " dragging" : ""}`} {...dropHandlers}>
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
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => void pickImage(e.target.files?.[0])}
        />
        {previewSrc ? (
          <div className="notes-image">
            <ImageLightbox src={previewSrc} alt="Image attached to the notes" className="image-preview" title="View the full image" />
            <div className="notes-image-side">
              <div className="notes-image-actions">
                <button type="button" className="button ghost small" onClick={() => fileInput.current?.click()} disabled={preparing || saving}>
                  {preparing ? <Loader2 className="spin" size={15} /> : <ImagePlus size={15} />}
                  {preparing ? "Preparing…" : "Replace"}
                </button>
                <button type="button" className="button ghost small" onClick={() => setImage(null)} disabled={preparing || saving}>
                  <Trash2 size={15} /> Remove
                </button>
              </div>
              <small>
                {image?.kind === "new" ? `Uploads when you ${existing ? "save" : "add the hackathon"}.` : "Drop or paste another image to replace it."}
              </small>
            </div>
            {dragging && <div className="drop-overlay" aria-hidden>Drop to replace the image</div>}
          </div>
        ) : (
          <button
            type="button"
            className={`dropzone${dragging ? " over" : ""}`}
            onClick={() => fileInput.current?.click()}
            disabled={preparing || saving}
          >
            {preparing ? <Loader2 className="spin" size={20} aria-hidden /> : <ImagePlus size={20} aria-hidden />}
            <span>
              {preparing ? (
                "Preparing the image…"
              ) : dragging ? (
                <strong>Drop the image here</strong>
              ) : (
                <>
                  <strong>Drag an image here</strong> or click to browse
                </>
              )}
            </span>
            <small>PNG, JPEG, WebP or GIF. You can also paste one into the notes.</small>
          </button>
        )}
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
