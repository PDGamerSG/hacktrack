"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Check, ExternalLink, ListChecks, Loader2 } from "lucide-react";
import { api, formatDate, useMounted, useNow } from "@/lib/client";
import { stepProgress } from "@/lib/workflow";
import { DAY_MS, msLeft, nextDue, phase, registrationLeft, shortLeftLabel, startsInLabel, timeLeftLabel, type Hackathon } from "@/lib/model";

/** The focus panel on the Add page: the nearest deadline that still needs a submission. */
export function NextUp({ hackathons, serverNow }: { hackathons: Hackathon[]; serverNow: number }) {
  const router = useRouter();
  const now = useNow(serverNow);
  const mounted = useMounted();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = nextDue(hackathons, now);
  const dueThisWeek = hackathons.filter(
    (h) => h !== next && h.status !== "submitted" && phase(h, now) !== "ended" && msLeft(h, now) <= 7 * DAY_MS,
  ).length;

  if (!next) {
    return (
      <section className="next-up" aria-label="Next deadline">
        <p className="eyebrow">Next deadline</p>
        <p className="next-name">Nothing due right now.</p>
        <p className="next-meta">Every open hackathon is submitted. Add a new one below or look in Found.</p>
        <div className="next-actions">
          <Link className="button on-focus" href="/found">
            Browse found hackathons <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      </section>
    );
  }

  const left = msLeft(next, now);
  const tone = left <= 2 * DAY_MS ? "urgent" : left <= 7 * DAY_MS ? "soon" : "later";
  const startsIn = phase(next, now) === "upcoming" ? startsInLabel(Date.parse(next.startAt) - now) : "";
  const reg = registrationLeft(next, now);

  async function markSubmitted() {
    if (!next) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/hackathons/${next.id}`, { method: "PATCH", body: { status: "submitted" } });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`next-up tone-${tone}`} aria-label="Next deadline">
      <p className="eyebrow">Next deadline</p>
      <a className="next-name" href={next.url} target="_blank" rel="noreferrer">
        {next.name} <ExternalLink size={15} aria-hidden />
      </a>
      <p className="next-count" aria-label={timeLeftLabel(left)}>
        <strong>{shortLeftLabel(left)}</strong> <span>left</span>
      </p>
      <p className="next-meta">
        {mounted ? `Deadline ${formatDate(next.endAt)}` : " "}
        {startsIn && ` · Starts in ${startsIn}`}
        {reg > 0 && ` · Registration closes in ${startsInLabel(reg)}`}
        {dueThisWeek > 0 && ` · ${dueThisWeek} more due this week`}
      </p>
      <div className="next-actions">
        <button className="button on-focus-primary" onClick={markSubmitted} disabled={busy}>
          {busy ? <Loader2 className="spin" size={16} /> : <Check size={16} />} Mark submitted
        </button>
        <Link className="button on-focus" href={`/hackathons/${next.id}`}>
          <ListChecks size={16} aria-hidden /> {stepsLabel(next)}
        </Link>
        <Link className="button on-focus" href="/timeline">
          Open timeline <ArrowRight size={16} aria-hidden />
        </Link>
      </div>
      {error && <p className="note error">{error}</p>}
    </section>
  );
}

function stepsLabel(h: Hackathon) {
  const { done, total } = stepProgress(h.steps);
  return total ? `Steps ${done}/${total}` : "Plan the work";
}
