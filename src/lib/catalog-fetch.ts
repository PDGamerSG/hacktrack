import { automaticSourceIds } from "./catalog-sources.ts";
import {
  deduplicateEvents,
  eventIsAllowed,
  type CatalogEvent,
  type HackathonCatalog,
  type SourceCheck,
} from "./catalog.ts";
import {
  parseAllHackathons,
  parseDevfolio,
  parseDevpost,
  parseETHGlobal,
  parseMLH,
  parseUnstop,
  parseWeMakeDevsEvents,
} from "./catalog-parsers.ts";

type Fetcher = typeof fetch;
export async function fetchPublicCatalogSource(
  id: string,
  fetcher: Fetcher = fetch,
  now = new Date(),
): Promise<CatalogEvent[]> {
  const checkedAt = now.toISOString();
  const budget = AbortSignal.timeout(45_000);
  async function read(url: string) {
    const response = await fetcher(url, {
      cache: "no-store",
      signal: AbortSignal.any([budget, AbortSignal.timeout(15_000)]),
      headers: {
        "User-Agent":
          "Hacktrack/1.0 (+https://hack.pallabdas.me; public event discovery)",
        Accept: "application/json,text/html;q=0.9",
      },
    });
    if (!response.ok)
      throw new Error(`Source returned HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 6_000_000)
      throw new Error("Source response exceeded the size limit.");
    return body;
  }
  const json = async (url: string): Promise<unknown> =>
    JSON.parse(await read(url));
  if (id === "devpost") {
    const pageUrl = (page: number) =>
      `https://devpost.com/api/hackathons?per_page=100&page=${page}&status[]=open&status[]=upcoming&order_by=deadline`;
    const first = (await json(pageUrl(1))) as {
      meta: { total_count: number; per_page: number };
    };
    const pages = Math.ceil(first.meta?.total_count / first.meta?.per_page);
    if (!Number.isFinite(pages) || pages > 40)
      throw new Error(
        "Devpost pagination changed or exceeded the current-events limit.",
      );
    const events = parseDevpost(first);
    for (let page = 2; page <= pages; page += 4) {
      const results = await Promise.all(
        Array.from({ length: Math.min(4, pages - page + 1) }, (_, i) =>
          json(pageUrl(page + i)),
        ),
      );
      for (const result of results) events.push(...parseDevpost(result));
    }
    return events;
  }
  if (id === "unstop") {
    const pageUrl = (page: number) =>
      `https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&oppstatus=open&per_page=100&page=${page}`;
    const first = (await json(pageUrl(1))) as { data: { last_page: number } };
    const pages = first.data?.last_page;
    if (!Number.isInteger(pages) || pages < 1 || pages > 20)
      throw new Error(
        "Unstop pagination changed or exceeded the open-events limit.",
      );
    const events = parseUnstop(first);
    for (let page = 2; page <= pages; page += 3) {
      const results = await Promise.all(
        Array.from({ length: Math.min(3, pages - page + 1) }, (_, i) =>
          json(pageUrl(page + i)),
        ),
      );
      for (const result of results) events.push(...parseUnstop(result));
    }
    return events;
  }
  if (id === "devfolio") {
    // The public API is ordered newest start date first. Stop after reaching
    // past events, rather than fetching years of archived seasons every day.
    const events: CatalogEvent[] = [];
    for (let page = 1; page <= 10; page++) {
      const data = (await json(
        `https://api.devfolio.co/api/hackathons?page=${page}&limit=100`,
      )) as { pages: number; result: unknown[] };
      const batch = parseDevfolio(data);
      events.push(...batch);
      if (
        page >= data.pages ||
        data.result.length < 100 ||
        batch
          .slice(-20)
          .every(
            (event) =>
              event.endDate && Date.parse(event.endDate) < now.getTime(),
          )
      )
        return events;
    }
    throw new Error("Devfolio exceeded the current-season pagination limit.");
  }
  if (id === "mlh") {
    const season = now.getUTCFullYear() + (now.getUTCMonth() >= 6 ? 1 : 0);
    const pages = await Promise.all(
      ["", "?region=APAC"].map((query) =>
        read(`https://www.mlh.com/seasons/${season}/events${query}`),
      ),
    );
    return pages.flatMap(parseMLH);
  }
  if (id === "ethglobal")
    return parseETHGlobal(await read("https://ethglobal.com/events"));
  if (id === "wemakedevs")
    return parseWeMakeDevsEvents(
      await read("https://www.wemakedevs.org/hackathons"),
      checkedAt,
    );
  if (id === "allhackathons") {
    const batches = await Promise.all(
      ["open", "upcoming"].map(async (status) => {
        const events: CatalogEvent[] = [];
        for (let page = 1; page <= 15; page++) {
          const result = parseAllHackathons(
            await read(
              `https://allhackathons.com/hackathons/?status=${status}&page=${page}`,
            ),
          );
          events.push(...result.events);
          if (!result.nextPage || page >= result.nextPage) return events;
        }
        throw new Error(
          "All Hackathons exceeded the current-events pagination limit.",
        );
      }),
    );
    return batches.flat();
  }
  throw new Error("Unknown catalog source.");
}

export async function collectPublicCatalog(
  options: {
    fallback?: HackathonCatalog;
    fetcher?: Fetcher;
    now?: Date;
    loadSource?: (
      id: string,
    ) => Promise<{ events: CatalogEvent[]; checkedAt: string }>;
  } = {},
): Promise<HackathonCatalog> {
  const now = options.now ?? new Date(),
    checkedAt = now.toISOString();
  const results = await Promise.all(
    automaticSourceIds.map(async (id) => {
      try {
        const result = options.loadSource
          ? await options.loadSource(id)
          : {
              events: await fetchPublicCatalogSource(id, options.fetcher, now),
              checkedAt,
            };
        const events = result.events;
        return {
          events,
          source: {
            id,
            checkedAt: result.checkedAt,
            status: "ok",
            count: deduplicateEvents(events).length,
            message: "",
          } satisfies SourceCheck,
        };
      } catch {
        const previous = options.fallback?.sources.find(
          (source) => source.id === id,
        );
        const events = (options.fallback?.events ?? []).flatMap((event) => {
          const sources = event.sources.filter((source) => source.id === id);
          return sources.length ? [{ ...event, sources }] : [];
        });
        return {
          events,
          source: {
            id,
            checkedAt: previous?.checkedAt || "",
            status: "unavailable",
            count: events.filter(eventIsAllowed).length,
            message: previous?.checkedAt
              ? "Could not refresh. Showing the last saved listings from this source."
              : "Could not read this source. Browse its website for current events.",
          } satisfies SourceCheck,
        };
      }
    }),
  );
  return {
    version: 1,
    checkedAt,
    events: deduplicateEvents(results.flatMap((result) => result.events)),
    sources: results.map((result) => result.source),
  };
}
