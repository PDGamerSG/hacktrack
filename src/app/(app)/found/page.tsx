import { after, connection } from "next/server";
import { FoundList, type FoundItem } from "@/components/found-list";
import { canonicalEventUrl } from "@/lib/catalog";
import { listHackathons } from "@/lib/db";
import { deployEnv } from "@/lib/deploy";
import { readFound, refreshFound } from "@/lib/discovery";
import { requestTime } from "@/lib/model";

export default async function FoundPage() {
  await connection();
  const [{ catalog, stale }, hackathons] = await Promise.all([readFound(), listHackathons()]);
  // The daily cron refreshes production, so page visits can use the saved catalog.
  if (stale && deployEnv !== "production") {
    after(() => refreshFound().catch(() => undefined));
  }
  const seen = Object.values(catalog.firstSeen);
  const baseline = seen.length ? seen.reduce((a, b) => (a < b ? a : b)) : "";
  const items: FoundItem[] = catalog.events.map((e) => ({
    id: e.id,
    name: e.name,
    url: e.url,
    organizer: e.organizer,
    sources: [...new Set(e.sources.map((s) => s.id))],
    start: e.startDate,
    end: e.submissionDeadline || e.endDate,
    registerBy: e.registrationDeadline,
    location: e.location,
    format: e.format,
    firstSeen: catalog.firstSeen[e.id] ?? catalog.checkedAt,
    notes: e.description.slice(0, 400),
  }));
  return (
    <section>
      <h1>Found hackathons</h1>
      <p className="muted">New open hackathons from WeMakeDevs, Devpost, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons. Track one to put it on the timeline.</p>
      <FoundList
        items={items}
        trackedUrls={hackathons.map((h) => canonicalEventUrl(h.url)).filter(Boolean)}
        checkedAt={catalog.checkedAt}
        serverNow={requestTime()}
        baseline={baseline}
      />
    </section>
  );
}
