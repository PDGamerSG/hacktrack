import { load } from "cheerio";
import {
  canonicalEventUrl,
  type CatalogEvent,
  type EventFormat,
} from "./catalog.ts";
import { hackathonSources } from "./catalog-sources.ts";
import { parseWeMakeDevsCatalog } from "./wemakedevs.ts";

type Row = Record<string, unknown>;
const row = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
export function cleanSourceText(value: unknown, max = 700) {
  const $ = load(str(value));
  $("script, style, iframe").remove();
  return $.root()
    .text()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .toWellFormed();
}
const date = (value: unknown) =>
  Number.isFinite(Date.parse(str(value))) ? str(value) : "";
const url = (value: unknown, base?: string) => {
  if (!str(value)) return "";
  try {
    const result = new URL(str(value), base).href;
    return canonicalEventUrl(result) ? result : "";
  } catch {
    return "";
  }
};
const indiaPattern =
  /\bindia(?:n)?\b|\b(?:IIT|IIIT|NIT|NITK|IGDTUW|TIET|BITS Pilani)\b|\b(?:Delhi|Mumbai|Bengaluru|Bangalore|Chennai|Hyderabad|Pune|Kolkata|Bhubaneswar|Surathkal|Vadodara|Patiala|Ranchi|Davanagere|Hubballi|Gorakhpur|Bidar|Jaipur|Noida|Kerala|Tamil Nadu|Gujarat|Uttar Pradesh|Maharashtra|Karnataka)\b/i;
function isIndia(country: string, evidence: string) {
  if (country) return /^(in|ind|india)$/i.test(country);
  return indiaPattern.test(evidence);
}
function event(
  sourceId: string,
  data: Partial<CatalogEvent> & Pick<CatalogEvent, "name" | "url" | "format">,
): CatalogEvent {
  return {
    id: canonicalEventUrl(data.url),
    websiteUrl: "",
    organizer:
      hackathonSources.find((s) => s.id === sourceId)?.name || sourceId,
    description: "",
    region: "international",
    country: "",
    location: "",
    startDate: "",
    endDate: "",
    registrationDeadline: "",
    submissionDeadline: "",
    dateLabel: "Dates to be announced",
    tags: [],
    eligibility:
      "Check the organizer's eligibility, age, country, and team requirements.",
    sources: [{ id: sourceId, url: data.url }],
    ...data,
  };
}

export function parseDevpostDates(label: string) {
  const parts = label.replace(/\./g, "").split(/\s+[-–]\s+/);
  if (parts.length > 2 || !parts.length) return { startDate: "", endDate: "" };
  const year = label.match(/\b(20\d{2})\b/g)?.at(-1);
  const toDate = (text: string, fallbackMonth = "") => {
    if (!year) return "";
    let value = text.trim();
    if (!/[A-Za-z]/.test(value)) value = `${fallbackMonth} ${value}`;
    if (!/\b20\d{2}\b/.test(value)) value += `, ${year}`;
    const result = Date.parse(`${value} UTC`);
    return Number.isFinite(result)
      ? new Date(result).toISOString().slice(0, 10)
      : "";
  };
  const month = parts[0].match(/[A-Za-z]+/)?.[0] || "";
  let startDate = toDate(parts[0]);
  const endDate = toDate(parts.at(-1)!, month);
  if (
    startDate &&
    endDate &&
    startDate > endDate &&
    !/\b20\d{2}\b/.test(parts[0])
  ) {
    const previousYear = new Date(`${startDate}T00:00:00Z`);
    previousYear.setUTCFullYear(previousYear.getUTCFullYear() - 1);
    startDate = previousYear.toISOString().slice(0, 10);
  }
  return { startDate, endDate };
}

export function parseDevpost(payload: unknown): CatalogEvent[] {
  const data = row(payload);
  if (!Array.isArray(data.hackathons))
    throw new Error("Devpost listing format changed.");
  return data.hackathons.flatMap((value) => {
    const item = row(value),
      name = cleanSourceText(item.title, 300),
      href = url(item.url);
    if (!name || !href) return [];
    const location = cleanSourceText(row(item.displayed_location).location);
    const format: EventFormat = /^online$/i.test(location)
      ? "Online"
      : /hybrid/i.test(location)
        ? "Hybrid"
        : location
          ? "In person"
          : "Not specified";
    const country = isIndia("", location) ? "India" : "";
    const label = cleanSourceText(item.submission_period_dates);
    const themes = list(item.themes)
      .map((theme) => cleanSourceText(row(theme).name, 60))
      .filter(Boolean);
    return [
      event("devpost", {
        name,
        url: href,
        format,
        location,
        country,
        region: country === "India" ? "india" : "international",
        organizer:
          cleanSourceText(item.organization_name, 200) || "Devpost organizer",
        ...parseDevpostDates(label),
        dateLabel: label || "Submission window not announced",
        tags: themes.slice(0, 12),
        description: `${themes.join(", ") || "Build a project and submit it on Devpost."}${item.prize_amount ? `. Listed prizes: ${cleanSourceText(item.prize_amount)}` : ""}`,
        eligibility: item.invite_only
          ? `Invitation or restricted eligibility: ${cleanSourceText(item.eligibility_requirement_invite_only_description) || "see event rules"}.`
          : "Check Devpost's country, age, employer, and team eligibility before entering.",
      }),
    ];
  });
}

export function parseDevfolio(payload: unknown): CatalogEvent[] {
  const data = row(payload);
  if (!Array.isArray(data.result))
    throw new Error("Devfolio listing format changed.");
  return data.result.flatMap((value) => {
    const item = row(value),
      settings = row(item.hackathon_setting);
    const slug = str(settings.subdomain) || str(item.slug);
    if (
      !/^[a-z0-9-]+$/.test(slug) ||
      item.private === true ||
      (item.type && item.type !== "HACKATHON")
    )
      return [];
    const name = cleanSourceText(item.name, 300),
      href = `https://${slug}.devfolio.co/`;
    if (!name) return [];
    const country = cleanSourceText(item.country),
      city = cleanSourceText(item.city);
    // A published country or venue determines geography; timezone alone does not.
    const india = isIndia(
      country,
      `${city} ${cleanSourceText(item.location)} ${cleanSourceText(item.desc, 1600)}`,
    );
    const format: EventFormat =
      settings.is_hybrid === true
        ? "Hybrid"
        : item.is_online === true
          ? "Online"
          : "In person";
    const startDate = date(item.starts_at),
      endDate = date(item.ends_at);
    const tags = list(item.themes)
      .map((theme) =>
        cleanSourceText(row(theme).name || row(row(theme).theme).name, 60),
      )
      .filter(Boolean)
      .slice(0, 12);
    return [
      event("devfolio", {
        name,
        url: href,
        websiteUrl: url(settings.site),
        organizer: name,
        format,
        country,
        location:
          [city, country].filter(Boolean).join(", ") ||
          (format === "Online" ? "Online" : "Location not published"),
        region: india ? "india" : "international",
        startDate,
        endDate,
        registrationDeadline: date(settings.reg_ends_at),
        dateLabel:
          startDate && endDate
            ? `${startDate.slice(0, 10)} – ${endDate.slice(0, 10)}`
            : "Dates to be announced",
        description: cleanSourceText(item.tagline || item.desc),
        tags,
      }),
    ];
  });
}

export function parseUnstop(payload: unknown): CatalogEvent[] {
  const data = row(row(payload).data);
  if (!Array.isArray(data.data))
    throw new Error("Unstop listing format changed.");
  return data.data.flatMap((value) => {
    const item = row(value);
    if (item.type !== "hackathons") return [];
    const href = url(item.seo_url || item.public_url, "https://unstop.com/");
    const name = cleanSourceText(item.title, 300);
    if (!href || !name) return [];
    const address = row(item.address_with_country_logo),
      registration = row(item.regnRequirements);
    const country = cleanSourceText(
      row(address.country).name || address.country_code,
    );
    const city = cleanSourceText(address.city),
      organizer =
        cleanSourceText(row(item.organisation).name, 200) || "Unstop organizer";
    const india = isIndia(
      country,
      `${city} ${str(address.state)} ${organizer} ${cleanSourceText(item.details, 1500)}`,
    );
    const format: EventFormat =
      item.region === "hybrid"
        ? "Hybrid"
        : item.region === "offline"
          ? "In person"
          : item.region === "online"
            ? "Online"
            : "Not specified";
    return [
      event("unstop", {
        name,
        url: href,
        organizer,
        country: country || (india ? "India" : ""),
        region: india ? "india" : "international",
        format,
        location:
          [city, country].filter(Boolean).join(", ") ||
          (india
            ? "India-based organizer"
            : format === "Online"
              ? "Online"
              : "Location not published"),
        endDate: date(item.end_date),
        registrationDeadline: date(registration.end_regn_dt),
        dateLabel: item.end_date
          ? `Event end: ${str(item.end_date).slice(0, 10)}`
          : "Dates to be announced",
        description: cleanSourceText(item.details),
        tags: list(item.required_skills)
          .slice(0, 6)
          .map((skill) => cleanSourceText(row(skill).skill, 60))
          .filter(Boolean),
        eligibility: `Check the event's student, degree, and round requirements.${format === "Hybrid" ? " An in-person round is required." : ""}${item.isPaid ? " Registration may require payment." : ""}`,
      }),
    ];
  });
}

export function parseMLH(html: string): CatalogEvent[] {
  const $ = load(html),
    text = $("script[data-page=app]").text();
  const props = row(row(JSON.parse(text)).props);
  if (!Array.isArray(props.upcomingEvents))
    throw new Error("MLH listing format changed.");
  return [...props.upcomingEvents, ...list(props.pastEvents)].flatMap(
    (value) => {
      const item = row(value),
        venue = row(item.venueAddress);
      const name = cleanSourceText(item.name, 300),
        href = url(item.url, "https://www.mlh.com");
      if (!name || !href) return [];
      const country = cleanSourceText(venue.country),
        india = isIndia(country, str(item.location));
      const format: EventFormat = /^(digital|online|virtual)$/.test(
        str(item.formatType),
      )
        ? "Online"
        : item.formatType === "hybrid"
          ? "Hybrid"
          : item.formatType === "physical"
            ? "In person"
            : "Not specified";
      return [
        event("mlh", {
          name,
          url: href,
          websiteUrl: url(item.websiteUrl),
          format,
          country: india ? "India" : country,
          region: india ? "india" : "international",
          location: cleanSourceText(item.location),
          startDate: date(item.startsAt),
          endDate: date(item.endsAt),
          dateLabel: cleanSourceText(item.dateRange),
          description:
            "A Major League Hacking season event. See the event website for applications and participation requirements.",
          tags: [
            "Student",
            ...list(row(item.customFields).hackathon_focus).map((tag) =>
              cleanSourceText(tag, 60),
            ),
          ].slice(0, 12),
        }),
      ];
    },
  );
}

function rscChunks(html: string) {
  let result = "";
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const call = /self\.__next_f\.push\(([\s\S]*)\)\s*;?\s*$/.exec(script[1]);
    if (!call) continue;
    try {
      const chunk: unknown = JSON.parse(call[1]);
      if (Array.isArray(chunk) && typeof chunk[1] === "string")
        result += chunk[1];
    } catch {
      /* Ignore unrelated scripts; never execute source code. */
    }
  }
  return result;
}
function serializedArray(payload: string, key: string): unknown[] {
  const marker = `"${key}":[`,
    at = payload.indexOf(marker);
  if (at < 0) throw new Error("Public event data was not found.");
  const start = at + marker.length - 1;
  let depth = 0,
    quoted = false,
    escaped = false;
  for (let i = start; i < payload.length; i++) {
    const c = payload[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0)
      return list(JSON.parse(payload.slice(start, i + 1)));
  }
  throw new Error("Incomplete public event data.");
}
export function parseETHGlobal(html: string): CatalogEvent[] {
  return serializedArray(rscChunks(html), "events").flatMap((value) => {
    const item = row(value);
    if (item.type !== "hackathon" || !/^[a-z0-9-]+$/.test(str(item.slug)))
      return [];
    const city = row(item.city),
      country = cleanSourceText(row(city.country).name || city.country);
    const location = cleanSourceText(city.name || item.city);
    const india = isIndia(country, `${location} ${str(item.name)}`);
    const format: EventFormat = /^(online|virtual)$/.test(str(item.medium))
      ? "Online"
      : item.medium === "hybrid"
        ? "Hybrid"
        : item.medium === "physical"
          ? "In person"
          : "Not specified";
    return [
      event("ethglobal", {
        name: cleanSourceText(item.name, 300),
        url: `https://ethglobal.com/events/${str(item.slug)}`,
        websiteUrl: url(item.website),
        format,
        country: country || (india ? "India" : ""),
        region: india ? "india" : "international",
        location:
          [location, country].filter(Boolean).join(", ") ||
          (format === "Online" ? "Online" : "Location not published"),
        startDate: date(item.startTime),
        endDate: date(item.endTime),
        registrationDeadline: date(item.signupDeadline),
        dateLabel: `${str(item.startTime).slice(0, 10)} – ${str(item.endTime).slice(0, 10)}`,
        description:
          cleanSourceText(item.tagline) ||
          "Build an Ethereum project with the ETHGlobal community.",
        tags: ["Web3", "Ethereum"],
      }),
    ];
  });
}

export function parseAllHackathons(html: string): {
  events: CatalogEvent[];
  nextPage: number | null;
} {
  const $ = load(html),
    events: CatalogEvent[] = [];
  const cards = $(".row.align-items-center.bg-white");
  if (
    !cards.length &&
    !/no (?:hackathons|results)|0 hackathons/i.test($.root().text())
  )
    throw new Error("All Hackathons listing format changed.");
  cards.each((_, element) => {
    const card = $(element),
      anchor = card.find('a.h5[href^="/hackathon/"]').first();
    const name = cleanSourceText(anchor.text(), 300),
      href = url(anchor.attr("href"), "https://allhackathons.com");
    if (!name || !href) return;
    const badge = cleanSourceText(card.find(".badge").text());
    const format: EventFormat = /^online$/i.test(badge)
      ? "Online"
      : /hybrid/i.test(badge)
        ? "Hybrid"
        : /in.person/i.test(badge)
          ? "In person"
          : "Not specified";
    const label = cleanSourceText(card.find(".col-lg-7 > p").first().text());
    const location = cleanSourceText(card.find(".font-size-sm").text());
    const description = cleanSourceText(card.find("p.text-muted").text());
    const india = isIndia("", `${location} ${description}`);
    events.push(
      event("allhackathons", {
        name,
        url: href,
        format,
        region: india ? "india" : "international",
        country: india ? "India" : "",
        location,
        description,
        dateLabel: label,
        ...parseDevpostDates(label),
        tags: card
          .find('a[href^="/themes/"]')
          .map((_, el) => cleanSourceText($(el).text(), 60))
          .get()
          .slice(0, 12),
      }),
    );
  });
  const pages = $(".endless_page_link")
    .map((_, el) =>
      Number(
        new URL(
          $(el).attr("href")!,
          "https://allhackathons.com",
        ).searchParams.get("page"),
      ),
    )
    .get()
    .filter(Number.isFinite);
  return { events, nextPage: pages.length ? Math.max(...pages) : null };
}

export function parseWeMakeDevsEvents(
  html: string,
  checkedAt: string,
): CatalogEvent[] {
  return parseWeMakeDevsCatalog(html, checkedAt).events.map((item) => {
    const format: EventFormat = item.formats.some((format) =>
      /hybrid/i.test(format),
    )
      ? "Hybrid"
      : item.formats.some((format) => /online|virtual/i.test(format)) ||
          /^online$/i.test(item.location)
        ? "Online"
        : item.formats.some((format) => /in.person|offline/i.test(format))
          ? "In person"
          : "Not specified";
    const india = isIndia("", item.location);
    return event("wemakedevs", {
      name: item.name,
      url: item.url,
      format,
      region: india ? "india" : "international",
      country: india ? "India" : "",
      location: item.location,
      startDate: item.startDate,
      endDate: item.endDate,
      dateLabel: item.dateLabel,
      tags: ["Community"],
      description: `WeMakeDevs community hackathon.${item.prize ? ` Listed prizes: ${item.prize}` : ""}`,
    });
  });
}
