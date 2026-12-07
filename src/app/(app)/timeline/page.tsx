import { connection } from "next/server";
import { Timeline } from "@/components/timeline";
import { readDatabase } from "@/lib/db";
import { requestTime } from "@/lib/model";

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await connection();
  const [db, params] = await Promise.all([readDatabase(), searchParams]);
  return (
    <section>
      <h1>Days left</h1>
      <p className="muted">Nearest deadline first. Each bar shows the time left until the submission deadline.</p>
      <Timeline
        hackathons={db.hackathons}
        serverNow={requestTime()}
        hasClaude={Boolean(db.settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY)}
        initialFilter={params.filter}
      />
    </section>
  );
}
