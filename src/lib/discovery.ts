import snapshot from "@/data/hackathon-catalog.json";
import { collectPublicCatalog } from "./catalog-fetch.ts";
import type { CatalogEvent, HackathonCatalog, SourceCheck } from "./catalog.ts";
import { readDoc, updateDoc } from "./storage.ts";

/** Hackathons found automatically on Devpost, WeMakeDevs, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons. */
export interface FoundCatalog {
  checkedAt: string;
  events: CatalogEvent[];
  /** Event id -> when Hacktrack first saw it. */
  firstSeen: Record<string, string>;
  sources: SourceCheck[];
}

const DOC = "found";
const STALE_MS = 12 * 3_600_000;

const isOpen = (event: CatalogEvent, now: number) => {
  const end = event.submissionDeadline || event.endDate;
  if (!end) return true;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(end) ? `${end}T23:59:59Z` : end);
  return !Number.isFinite(t) || t >= now;
};

function fromSnapshot(): FoundCatalog {
  const s = snapshot as HackathonCatalog;
  const now = Date.now();
  return {
    checkedAt: s.checkedAt,
    events: s.events.filter((e) => isOpen(e, now)),
    firstSeen: Object.fromEntries(s.events.map((e) => [e.id, s.checkedAt])),
    sources: s.sources,
  };
}

export async function readFound() {
  const stored = await readDoc<FoundCatalog | null>(DOC, () => null);
  const catalog = stored ?? fromSnapshot();
  const now = Date.now();
  return {
    catalog: { ...catalog, events: catalog.events.filter((e) => isOpen(e, now)) },
    stale: !stored || now - Date.parse(catalog.checkedAt) > STALE_MS,
  };
}

/** Fetches every source, keeps open events, and returns the ones never seen before. */
export async function refreshFound() {
  const previous = await readDoc<FoundCatalog | null>(DOC, () => null);
  const base = previous ?? fromSnapshot();
  const fresh = await collectPublicCatalog({
    fallback: { version: 1, checkedAt: base.checkedAt, events: base.events, sources: base.sources },
  });
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const events = fresh.events
    .filter((e) => isOpen(e, now))
    .map((e) => ({ ...e, description: e.description.slice(0, 400) }));
  const firstSeen: Record<string, string> = {};
  const newEvents: CatalogEvent[] = [];
  for (const e of events) {
    const seen = base.firstSeen[e.id];
    firstSeen[e.id] = seen ?? nowIso;
    if (!seen) newEvents.push(e);
  }
  const catalog: FoundCatalog = { checkedAt: fresh.checkedAt, events, firstSeen, sources: fresh.sources };
  await updateDoc<FoundCatalog>(DOC, () => catalog, (doc) => {
    Object.assign(doc, catalog);
  });
  return { catalog, newEvents };
}
