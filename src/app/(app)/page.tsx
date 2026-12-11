import Link from "next/link";
import { connection } from "next/server";
import { HackathonForm } from "@/components/hackathon-form";
import { NextUp } from "@/components/next-up";
import { readDatabase } from "@/lib/db";
import { requestTime, summarize } from "@/lib/model";

export default async function AddPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  await connection();
  const [db, params] = await Promise.all([readDatabase(), searchParams]);
  const now = requestTime();
  const s = summarize(db.hackathons, now);
  const hasClaude = Boolean(db.settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY);
  const stats = [
    { label: "Ongoing now", value: s.live, href: "/timeline?filter=live", tone: "live" },
    { label: "Not submitted", value: s.notSubmitted, href: "/timeline?filter=not_submitted", tone: "soon" },
    { label: "Submitted", value: s.submitted, href: "/timeline?filter=submitted", tone: "done" },
    { label: "Missed", value: s.missed, href: "/timeline?filter=ended", tone: "missed" },
  ];
  return (
    <>
      <div className="overview">
        <NextUp hackathons={db.hackathons} serverNow={now} />
        <section className="stats" aria-label="Summary">
          {stats.map((stat) => (
            <Link key={stat.label} href={stat.href} className={`stat stat-${stat.tone}`}>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </Link>
          ))}
        </section>
      </div>
      <section className="card">
        <h1>Add a hackathon</h1>
        <p className="muted lead">Paste the link, then set when it starts and ends. Everyone using Hacktrack sees it.</p>
        <HackathonForm hasClaude={hasClaude} initialUrl={typeof params.url === "string" ? params.url : ""} />
      </section>
    </>
  );
}
