import { safeUrl } from "./catalog.ts";

export interface WeMakeDevsListing {
  id: string;
  name: string;
  url: string;
  dateLabel: string;
  startDate: string;
  endDate: string;
  location: string;
  prize: string;
  formats: string[];
}

export interface WeMakeDevsCatalog {
  sourceUrl: string;
  checkedAt: string;
  events: WeMakeDevsListing[];
}

export const WEMAKEDEVS_URL = "https://www.wemakedevs.org/hackathons";
export type CatalogChanges = Record<string, "new" | "updated">;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function date(value: unknown): string {
  const result = text(value);
  return Number.isFinite(Date.parse(result)) ? result : "";
}

function cardsFromPayload(payload: string): unknown[] | null {
  const marker = /"cards"\s*:\s*\[/.exec(payload);
  if (!marker) return null;
  const start = marker.index + marker[0].lastIndexOf("[");
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < payload.length; index++) {
    const char = payload[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "[") depth++;
    else if (char === "]" && --depth === 0)
      return JSON.parse(payload.slice(start, index + 1));
  }
  return null;
}

export function parseWeMakeDevsCatalog(
  html: string,
  checkedAt: string,
): WeMakeDevsCatalog {
  // Read published catalog data from Next's serialized page, never execute source scripts.
  const chunks: string[] = [];
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const call = /self\.__next_f\.push\(([\s\S]*)\)\s*;?\s*$/.exec(script[1]);
    if (!call) continue;
    try {
      const chunk: unknown = JSON.parse(call[1]);
      if (Array.isArray(chunk) && typeof chunk[1] === "string")
        chunks.push(chunk[1]);
    } catch {
      // Other scripts on the source page aren't catalog data.
    }
  }
  let cards: unknown[] | null;
  try {
    cards = cardsFromPayload(chunks.join(""));
  } catch {
    throw new Error("The WeMakeDevs catalog format changed. Try again later.");
  }
  if (!cards?.length || cards.length > 500)
    throw new Error(
      "The WeMakeDevs catalog could not be read. Try again later.",
    );
  const seen = new Set<string>();
  const events = cards.flatMap((raw): WeMakeDevsListing[] => {
    if (!raw || typeof raw !== "object") return [];
    const card = raw as Record<string, unknown>;
    const name = text(card.title);
    let url: URL;
    try {
      url = new URL(text(card.href), WEMAKEDEVS_URL);
    } catch {
      return [];
    }
    if (!name || !text(card.href) || !safeUrl(url.href)) return [];
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (key.startsWith("utm_")) url.searchParams.delete(key);
    if (seen.has(url.href)) return [];
    seen.add(url.href);
    return [
      {
        id: text(card.id) || url.href,
        name,
        url: url.href,
        dateLabel:
          text(card.displayDateOverride) ||
          text(card.date) ||
          "Dates to be announced",
        startDate: date(card.startDate),
        endDate: date(card.endDate),
        location: text(card.location),
        prize: text(card.prize).replace(/^\$\$/, "$"),
        formats: Array.isArray(card.formats)
          ? card.formats.filter(
              (format): format is string => typeof format === "string",
            )
          : [],
      },
    ];
  });
  if (!events.length)
    throw new Error("No valid WeMakeDevs catalog entries were found.");
  return { sourceUrl: WEMAKEDEVS_URL, checkedAt, events };
}

export function catalogPhase(
  event: WeMakeDevsListing,
  now = new Date(),
): "Upcoming" | "Ongoing" | "Past" | "Dates TBA" {
  if (event.endDate && Date.parse(event.endDate) < now.getTime()) return "Past";
  if (event.startDate && Date.parse(event.startDate) > now.getTime())
    return "Upcoming";
  return event.startDate && event.endDate ? "Ongoing" : "Dates TBA";
}

export function catalogChanges(
  previous: WeMakeDevsCatalog | null,
  next: WeMakeDevsCatalog,
): CatalogChanges {
  if (!previous) return {};
  const before = new Map(previous.events.map((event) => [event.url, event]));
  const changes: CatalogChanges = {};
  for (const event of next.events) {
    const old = before.get(event.url);
    if (!old) changes[event.url] = "new";
    else if (
      ["name", "dateLabel", "startDate", "endDate", "location", "prize"].some(
        (key) =>
          old[key as keyof WeMakeDevsListing] !==
          event[key as keyof WeMakeDevsListing],
      ) ||
      old.formats.join() !== event.formats.join()
    )
      changes[event.url] = "updated";
  }
  return changes;
}

export function isWeMakeDevsEvent(event: {
  organizer: string;
  url: string;
}): boolean {
  if (/wemakedevs/i.test(event.organizer)) return true;
  try {
    return [
      "wemakedevs.org",
      "www.wemakedevs.org",
      "archive.wemakedevs.org",
    ].includes(new URL(event.url).hostname);
  } catch {
    return false;
  }
}

export function isWeMakeDevsCatalog(
  value: unknown,
): value is WeMakeDevsCatalog {
  if (!value || typeof value !== "object") return false;
  const catalog = value as WeMakeDevsCatalog;
  return (
    catalog.sourceUrl === WEMAKEDEVS_URL &&
    Number.isFinite(Date.parse(catalog.checkedAt)) &&
    Array.isArray(catalog.events) &&
    catalog.events.length > 0 &&
    catalog.events.length <= 500 &&
    catalog.events.every(
      (event) =>
        event &&
        [
          "id",
          "name",
          "url",
          "dateLabel",
          "startDate",
          "endDate",
          "location",
          "prize",
        ].every(
          (key) => typeof event[key as keyof WeMakeDevsListing] === "string",
        ) &&
        safeUrl(event.url) &&
        Array.isArray(event.formats) &&
        event.formats.every((format) => typeof format === "string"),
    )
  );
}
