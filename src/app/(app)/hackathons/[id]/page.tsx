import { resolveAi } from "@/lib/ai-providers";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { Workspace } from "@/components/workspace";
import { readDatabase } from "@/lib/db";
import { phase, requestTime } from "@/lib/model";

type Props = { params: Promise<{ id: string }> };

/** One read per request, shared by the metadata and the page. */
const load = cache(async (id: string) => {
  const db = await readDatabase();
  return { db, hackathon: db.hackathons.find((h) => h.id === id) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hackathon } = await load((await params).id);
  return { title: hackathon ? `${hackathon.name} · Hacktrack` : "Not found · Hacktrack" };
}

export default async function HackathonPage({ params }: Props) {
  await connection();
  const { db, hackathon } = await load((await params).id);
  if (!hackathon) notFound();
  const now = requestTime();
  // Lessons carry forward: open retro actions from other hackathons, while this one is still ahead.
  const retroTickets =
    phase(hackathon, now) === "ended"
      ? []
      : db.hackathons
          .filter((h) => h.id !== hackathon.id)
          .flatMap((h) => (h.tickets ?? []).filter((t) => t.origin === "retro" && t.status !== "done").map((ticket) => ({ hackathon: { id: h.id, name: h.name }, ticket })));
  return (
    <Workspace
      hackathon={hackathon}
      retroTickets={retroTickets}
      serverNow={now}
      hasAi={Boolean(resolveAi(db.settings))}
    />
  );
}
