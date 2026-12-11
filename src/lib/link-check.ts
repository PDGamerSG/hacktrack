/** Checks that saved links open for someone who is not signed in: what a judge sees. */
import { PRIVATE_HOST } from "./enrich.ts";
import type { HackathonLink, LinkCheck } from "./workflow.ts";

const SIGN_IN = /(^|\.)accounts\.google\.com$|(^|\/)login|signin|sign-in|\/auth\b/i;

async function check(url: string): Promise<Omit<LinkCheck, "at">> {
  let current = url;
  // Redirects are followed by hand so none can lead to a private address.
  for (let hop = 0; hop < 5; hop++) {
    const target = new URL(current);
    if (PRIVATE_HOST.test(target.hostname)) return { ok: false, status: 0, note: "Private network address" };
    let response: Response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Hacktrack link check)", Accept: "text/html,*/*" },
      });
    } catch {
      return { ok: false, status: 0, note: "Could not be reached" };
    }
    void response.body?.cancel().catch(() => {});
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) {
      current = new URL(next, current).toString();
      const host = new URL(current);
      if (SIGN_IN.test(host.hostname) || SIGN_IN.test(host.pathname)) return { ok: false, status: response.status, note: "Asks to sign in: it may be private" };
      continue;
    }
    if (response.status === 401 || response.status === 403) return { ok: false, status: response.status, note: "Needs access: it may be private" };
    if (response.status === 404) return { ok: false, status: 404, note: "Not found: private or deleted" };
    if (response.status === 429) return { ok: true, status: 429, note: "Rate limited: try again later" };
    if (!response.ok) return { ok: false, status: response.status, note: `Returned HTTP ${response.status}` };
    return { ok: true, status: response.status, note: "" };
  }
  return { ok: false, status: 0, note: "Too many redirects" };
}

/** Checks up to 30 links, five at a time. */
export async function checkLinks(links: HackathonLink[]): Promise<Record<string, LinkCheck>> {
  const out: Record<string, LinkCheck> = {};
  const queue = links.slice(0, 30);
  async function worker() {
    for (let link = queue.shift(); link; link = queue.shift()) out[link.id] = { ...(await check(link.url)), at: new Date().toISOString() };
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  return out;
}
