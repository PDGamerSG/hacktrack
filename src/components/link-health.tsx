"use client";

import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { api } from "@/lib/client";
import type { Hackathon } from "@/lib/model";
import type { LinkCheck } from "@/lib/workflow";
import type { Run, Saved } from "./workspace";

/** Opens every saved link as a stranger would, so a private repo or video shows up before the judges see it. */
export function LinkCheckButton({ h, busy, run }: { h: Hackathon; busy: string; run: Run }) {
  return (
    <button className="button small ghost" disabled={busy === "link-check"} onClick={() => run("link-check", () => api<Saved>(`/api/hackathons/${h.id}/links/check`, { method: "POST" }))} title="Open every link without signing in, as a judge would">
      {busy === "link-check" ? <Loader2 className="spin" size={14} /> : <ShieldCheck size={14} />} Check links
    </button>
  );
}

export function LinkHealth({ check }: { check?: LinkCheck }) {
  if (!check) return null;
  const when = new Date(check.at).toLocaleString();
  return check.ok ? (
    <span className="link-health ok" title={`Opened fine (${when})${check.note ? `. ${check.note}` : ""}`} aria-label="Opens without signing in">
      <CheckCircle2 size={14} aria-hidden />
    </span>
  ) : (
    <span className="link-health bad" title={`Checked ${when}`}>
      <AlertTriangle size={13} aria-hidden /> {check.note}
    </span>
  );
}
