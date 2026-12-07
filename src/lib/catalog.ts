import { automaticSourceIds, hackathonSources } from "./catalog-sources.ts";

export function safeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export type CatalogRegion = "india" | "international";
export type EventFormat = "Online" | "In person" | "Hybrid" | "Not specified";
export interface CatalogEvent {
  id: string;
  name: string;
  url: string;
  websiteUrl: string;
  organizer: string;
  description: string;
  region: CatalogRegion;
  country: string;
  location: string;
  format: EventFormat;
  startDate: string;
  endDate: string;
  registrationDeadline: string;
  submissionDeadline: string;
  dateLabel: string;
  tags: string[];
  eligibility: string;
  sources: { id: string; url: string }[];
}
export interface SourceCheck {
  id: string;
  checkedAt: string;
  status: "ok" | "unavailable";
  count: number;
  message: string;
}
export interface HackathonCatalog {
  version: 1;
  checkedAt: string;
  events: CatalogEvent[];
  sources: SourceCheck[];
}
export type CatalogChanges = Record<string, "new" | "updated">;

export function canonicalEventUrl(raw: string): string {
  if (!safeUrl(raw)) return "";
  const url = new URL(raw);
  url.protocol = "https:";
  url.hostname = url.hostname.replace(/^www\./, "");
  url.hash = "";
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_|ref$|source$|fbclid$|gclid$)/i.test(key))
      url.searchParams.delete(key);
  url.searchParams.sort();
  return url.href.replace(/\/$/, "");
}

function timestamp(value: string, end = false) {
  return Date.parse(
    /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? `${value}T${end ? "23:59:59" : "00:00:00"}Z`
      : value,
  );
}
export function catalogEventPhase(
  event: CatalogEvent,
  now = new Date(),
): "Upcoming" | "Live" | "Ended" | "Dates TBA" {
  if (event.endDate && timestamp(event.endDate, true) < now.getTime())
    return "Ended";
  if (event.startDate && timestamp(event.startDate) > now.getTime())
    return "Upcoming";
  if (event.startDate && event.endDate) return "Live";
  return "Dates TBA";
}
export function catalogDate(value: string) {
  if (!value || !Number.isFinite(timestamp(value))) return "Not announced";
  return new Date(timestamp(value)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(value.length === 10 ? { timeZone: "UTC" } : {}),
  });
}
export function eventIsAllowed(event: Pick<CatalogEvent, "region" | "format">) {
  return event.region === "india" || event.format === "Online";
}

export function deduplicateEvents(input: CatalogEvent[]): CatalogEvent[] {
  const events: CatalogEvent[] = [];
  const byUrl = new Map<string, CatalogEvent>();
  const byName = new Map<string, CatalogEvent[]>();
  for (const raw of input) {
    if (!raw.name.trim() || !canonicalEventUrl(raw.url)) continue;
    const event = {
      ...raw,
      sources: raw.sources.map((s) => ({ ...s })),
      tags: [...new Set(raw.tags)],
    };
    // Organizer homepages are often reused across different events and years.
    // Only event URLs and attributed listing URLs are identity keys.
    const urls = [event.url, ...event.sources.map((s) => s.url)]
      .map(canonicalEventUrl)
      .filter(Boolean);
    const name = event.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const existing =
      urls.map((url) => byUrl.get(url)).find(Boolean) ??
      (byName.get(name) ?? []).find((candidate) => {
        // Equal titles alone cannot merge recurring events in different seasons.
        const a = timestamp(candidate.startDate || candidate.endDate);
        const b = timestamp(event.startDate || event.endDate);
        return (
          Number.isFinite(a) &&
          Number.isFinite(b) &&
          Math.abs(a - b) < 45 * 86_400_000
        );
      });
    if (existing) {
      for (const source of event.sources)
        if (
          !existing.sources.some(
            (item) => item.id === source.id && item.url === source.url,
          )
        )
          existing.sources.push(source);
      existing.tags = [...new Set([...existing.tags, ...event.tags])].slice(
        0,
        12,
      );
      if (event.region === "india") {
        existing.region = "india";
        existing.country = event.country || existing.country;
        existing.location = event.location || existing.location;
      }
      // A required physical final overrides a source's broad "online" label.
      if (
        event.format === "Hybrid" ||
        (event.format === "In person" && existing.format === "Online")
      )
        existing.format = event.format;
      if (!existing.websiteUrl) existing.websiteUrl = event.websiteUrl;
      for (const key of [
        "startDate",
        "endDate",
        "registrationDeadline",
        "submissionDeadline",
        "description",
        "eligibility",
      ] as const)
        if (!existing[key] && event[key]) existing[key] = event[key];
      for (const url of urls) byUrl.set(url, existing);
    } else {
      event.id = canonicalEventUrl(event.url);
      events.push(event);
      byName.set(name, [...(byName.get(name) ?? []), event]);
      for (const url of urls) byUrl.set(url, event);
    }
  }
  return events.filter(eventIsAllowed);
}

export function discoveryChanges(
  previous: HackathonCatalog,
  next: HackathonCatalog,
): CatalogChanges {
  const existing = new Map(previous.events.map((event) => [event.id, event]));
  const changes: CatalogChanges = {};
  for (const event of next.events) {
    const old = existing.get(event.id);
    if (!old) changes[event.id] = "new";
    else if (JSON.stringify(event) !== JSON.stringify(old))
      changes[event.id] = "updated";
  }
  return changes;
}

export function mergeCatalogSnapshots(
  previous: HackathonCatalog | null,
  incoming: HackathonCatalog,
): HackathonCatalog {
  if (!previous) return incoming;
  const events: CatalogEvent[] = [];
  const sources = incoming.sources.map((check) => {
    const old = previous.sources.find((source) => source.id === check.id);
    const keepOld =
      old?.checkedAt &&
      (!check.checkedAt ||
        Date.parse(old.checkedAt) > Date.parse(check.checkedAt));
    const sourceCatalog = keepOld ? previous : incoming;
    for (const event of sourceCatalog.events) {
      const attribution = event.sources.filter(
        (source) => source.id === check.id,
      );
      if (attribution.length) events.push({ ...event, sources: attribution });
    }
    return keepOld
      ? { ...old, status: check.status, message: check.message }
      : check;
  });
  return {
    ...incoming,
    checkedAt:
      Date.parse(previous.checkedAt) > Date.parse(incoming.checkedAt)
        ? previous.checkedAt
        : incoming.checkedAt,
    sources,
    events: deduplicateEvents(events),
  };
}

export function isHackathonCatalog(value: unknown): value is HackathonCatalog {
  if (!value || typeof value !== "object") return false;
  const data = value as HackathonCatalog;
  const validDate = (v: unknown) =>
    typeof v === "string" && (!v || Number.isFinite(Date.parse(v)));
  if (
    data.version !== 1 ||
    !data.checkedAt ||
    !validDate(data.checkedAt) ||
    !Array.isArray(data.events) ||
    data.events.length > 5000 ||
    !Array.isArray(data.sources) ||
    data.sources.length !== automaticSourceIds.length
  )
    return false;
  if (
    new Set(data.sources.map((source) => source?.id)).size !==
    automaticSourceIds.length
  )
    return false;
  const known = new Set(hackathonSources.map((source) => source.id as string));
  if (
    !data.sources.every(
      (s) =>
        s &&
        automaticSourceIds.some((id) => id === s.id) &&
        (s.status === "ok" || s.status === "unavailable") &&
        validDate(s.checkedAt) &&
        (s.status !== "ok" || Boolean(s.checkedAt)) &&
        typeof s.message === "string" &&
        Number.isInteger(s.count) &&
        s.count >= 0,
    )
  )
    return false;
  return data.events.every(
    (event) =>
      event &&
      [
        "id",
        "name",
        "url",
        "websiteUrl",
        "organizer",
        "description",
        "country",
        "location",
        "dateLabel",
        "eligibility",
      ].every((key) => typeof event[key as keyof CatalogEvent] === "string") &&
      event.name.length > 0 &&
      event.name.length <= 300 &&
      event.description.length <= 2000 &&
      safeUrl(event.url) &&
      event.url.length <= 2048 &&
      (!event.websiteUrl || safeUrl(event.websiteUrl)) &&
      (event.region === "india" || event.region === "international") &&
      ["Online", "In person", "Hybrid", "Not specified"].includes(
        event.format,
      ) &&
      eventIsAllowed(event) &&
      [
        event.startDate,
        event.endDate,
        event.registrationDeadline,
        event.submissionDeadline,
      ].every(validDate) &&
      Array.isArray(event.tags) &&
      event.tags.length <= 20 &&
      event.tags.every((tag) => typeof tag === "string") &&
      Array.isArray(event.sources) &&
      event.sources.length > 0 &&
      event.sources.length <= 20 &&
      event.sources.every(
        (source) => source && known.has(source.id) && safeUrl(source.url),
      ),
  );
}
