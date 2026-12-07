import Link from "next/link";
import { connection } from "next/server";
import { HackathonForm } from "@/components/hackathon-form";
import { readDatabase } from "@/lib/db";
import { requestTime, summarize } from "@/lib/model";

export default async function AddPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  await connection();
  const [db, params] = await Promise.all([readDatabase(), searchParams]);
  const s = summarize(db.hackathons, requestTime());
  const hasClaude = Boolean(db.settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY);
  const stats = [
    { label: "Ongoing now", value: s.live, href: "/timeline?filter=live" },
    { label: "Submitted", value: s.submitted, href: "/timeline?filter=submitted" },
    { label: "Not submitted", value: s.notSubmitted, href: "/timeline?filter=not_submitted" },
    { label: "Missed", value: s.missed, href: "/timeline?filter=ended" },
  ];
  return (
    <>
      <section className="stats" aria-label="Summary">
        {stats.map((stat) => (
          <Link key={stat.label} href={stat.href} className="stat">
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </Link>
        ))}
      </section>
      <section className="card">
        <h1>Add a hackathon</h1>
        <p className="muted">Paste the link, then set when it starts and ends. Everyone who signs in sees it.</p>
        <HackathonForm hasClaude={hasClaude} initialUrl={typeof params.url === "string" ? params.url : ""} />
      </section>
    </>
  );
}
