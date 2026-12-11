import { load } from "cheerio";
import { z } from "zod";
import { askModel } from "./ai.ts";
import { shortName, type AiConfig } from "./ai-providers.ts";
import { canonicalEventUrl, safeUrl, type CatalogEvent } from "./catalog.ts";
import { PRIVATE_HOST } from "./hosts.ts";

export { PRIVATE_HOST };

export interface EnrichResult {
  name: string;
  startAt: string;
  endAt: string;
  registerBy: string;
  notes: string;
  source: string;
  /** How the details were found. */
  via: "catalog" | "ai" | "page" | "none";
  /** With via "ai": which service read the page, e.g. "Gemini". */
  by?: string;
  warning: string;
}


const toIso = (value: string) => {
  if (!value) return "";
  const v = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:00Z` : value;
  return Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : "";
};
/** Registration must close by the end; drop a date that does not. */
const regBefore = (reg: string, end: string) => (reg && end && Date.parse(reg) <= Date.parse(end) ? reg : "");
const startIso = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) ? toIso(`${value}T00:00:00Z`) : toIso(value);

export function fromCatalogEvent(event: CatalogEvent): EnrichResult {
  const endAt = toIso(event.submissionDeadline || event.endDate);
  return {
    name: event.name,
    startAt: startIso(event.startDate),
    endAt,
    registerBy: regBefore(toIso(event.registrationDeadline), endAt),
    notes: [event.description, event.location && `Location: ${event.location}`, event.format !== "Not specified" && `Format: ${event.format}`]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1500),
    source: event.sources[0]?.id ?? "manual",
    via: "catalog",
    warning: "",
  };
}

export function matchCatalog(url: string, events: CatalogEvent[]) {
  const key = canonicalEventUrl(url);
  if (!key) return undefined;
  return events.find((e) =>
    [e.url, e.websiteUrl, ...e.sources.map((s) => s.url)].some((u) => u && canonicalEventUrl(u) === key),
  );
}

export interface PageInfo {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  text: string;
}

export async function readPage(url: string): Promise<PageInfo> {
  const host = new URL(url).hostname;
  if (PRIVATE_HOST.test(host)) throw new Error("Private network addresses are not allowed.");
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; Hacktrack/2.0; +https://hack.pallabdas.me)",
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!response.ok) throw new Error(`The page returned HTTP ${response.status}.`);
  const html = (await response.text()).slice(0, 3_000_000);
  const $ = load(html);
  const meta = (name: string) =>
    $(`meta[property="${name}"]`).attr("content") || $(`meta[name="${name}"]`).attr("content") || "";
  let startDate = "", endDate = "";
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      for (const item of [data, ...(Array.isArray(data) ? data : data["@graph"] ?? [])].flat()) {
        if (item && typeof item === "object" && /Event/i.test(String(item["@type"] ?? ""))) {
          startDate ||= String(item.startDate ?? "");
          endDate ||= String(item.endDate ?? "");
        }
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  });
  $("script, style, noscript, svg, iframe").remove();
  return {
    title: (meta("og:title") || $("title").text()).trim().slice(0, 200),
    description: (meta("og:description") || meta("description")).trim().slice(0, 600),
    startDate,
    endDate,
    text: $("body").text().replace(/\s+/g, " ").trim().slice(0, 40_000),
  };
}

const Extracted = z.object({
  name: z.string().describe("The hackathon's name, without the platform name."),
  start_at: z.string().describe("ISO 8601 start date-time with UTC offset, or empty string if unknown."),
  end_at: z.string().describe("ISO 8601 date-time with UTC offset of the final submission deadline (or the end of the event), or empty string if unknown."),
  registration_end: z.string().describe("ISO 8601 date-time with UTC offset when registration or applications close, or empty string if not stated."),
  summary: z.string().describe("Two or three short lines: theme, prizes, format/location, team size. Plain text."),
});

/** Asks the configured AI service. Without our own copy of the page, only Claude can fetch it. */
async function askAi(config: AiConfig, url: string, page: PageInfo | null) {
  const today = new Date().toISOString();
  const pageText = page
    ? `Title: ${page.title}\nMeta description: ${page.description}\nStructured data start: ${page.startDate}\nStructured data end: ${page.endDate}\n\nPage text:\n${page.text}`
    : "The page could not be downloaded. Use the web_fetch tool to read it.";
  return askModel(config, {
    schema: Extracted,
    maxTokens: 4000,
    timeoutMs: 45_000,
    webFetch: !page,
    system:
      "You extract hackathon details from a web page for a deadline tracker. Report only what the page states. When a time has no time zone, assume the organizer's stated zone, else UTC. If only a date is given for the deadline, use 23:59 that day. Prefer the project submission deadline over the event's last day when both exist.",
    prompt: `Current time: ${today}\nHackathon link: ${url}\n\n${pageText}`,
  });
}

export async function enrichUrl(url: string, ai: AiConfig | null, catalog: CatalogEvent[]): Promise<EnrichResult> {
  if (!safeUrl(url)) throw new Error("Enter a valid http(s) link.");
  const known = matchCatalog(url, catalog);
  let page: PageInfo | null = null;
  let pageError = "";
  try {
    page = await readPage(url);
  } catch (error) {
    pageError = error instanceof Error ? error.message : "The page could not be read.";
  }

  // Only Claude can fetch a page itself; other services need our copy of it.
  if (ai && (page || ai.provider === "anthropic")) {
    try {
      const out = await askAi(ai, url, page);
      const fallback = known ? fromCatalogEvent(known) : null;
      const endAt = toIso(out.end_at) || fallback?.endAt || "";
      return {
        name: out.name || fallback?.name || page?.title || "",
        startAt: toIso(out.start_at) || fallback?.startAt || "",
        endAt,
        registerBy: regBefore(toIso(out.registration_end) || fallback?.registerBy || "", endAt),
        notes: out.summary.slice(0, 1500) || fallback?.notes || "",
        source: fallback?.source ?? "manual",
        via: "ai",
        by: shortName(ai.provider),
        warning: "",
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : `${shortName(ai.provider)} could not read the page.`;
      if (known) return { ...fromCatalogEvent(known), warning: `${reason} Used saved listing details instead.` };
      if (page) return { ...basic(page), warning: `${reason} Filled what the page states; check the dates.` };
      throw new Error(`${reason} ${pageError}`.trim());
    }
  }

  if (known) return fromCatalogEvent(known);
  if (page)
    return {
      ...basic(page),
      warning: page.endDate ? "" : "No dates found on the page. Add an AI key in Settings (Claude, ChatGPT, Gemini or others) for smarter auto-fill, or enter dates by hand.",
    };
  throw new Error(pageError || "The page could not be read.");
}

function basic(page: PageInfo): EnrichResult {
  return {
    name: page.title.replace(/\s*[|·–-]\s*(Devpost|Devfolio|Unstop|MLH|WeMakeDevs).*$/i, "").trim(),
    startAt: startIso(page.startDate),
    endAt: toIso(page.endDate),
    registerBy: "",
    notes: page.description,
    source: "manual",
    via: "page",
    warning: "",
  };
}
