"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, ExternalLink, Loader2, Plus, RefreshCw } from "lucide-react";
import { api, formatDate, useMounted } from "@/lib/client";
import { canonicalEventUrl } from "@/lib/catalog";
import { sourceName } from "@/lib/catalog-sources";

export interface FoundItem {
  id: string;
  name: string;
  url: string;
  organizer: string;
  sources: string[];
  start: string;
  end: string;
  /** When registration closes, if the listing says. */
  registerBy: string;
  location: string;
  format: string;
  firstSeen: string;
  notes: string;
}

const SOURCES = ["wemakedevs", "devpost", "devfolio", "unstop", "mlh", "ethglobal", "allhackathons"];
const WEEK = 7 * 86_400_000;

const toIso = (value: string, endOfDay: boolean) => {
  if (!value) return "";
  const v = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${endOfDay ? "23:59:00" : "00:00:00"}Z` : value;
  return Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : "";
};

/** Listings sometimes give a registration date after the end; drop it then. */
const regBefore = (reg: string, end: string) => (reg && end && Date.parse(reg) <= Date.parse(end) ? reg : "");

export function FoundList({ items, trackedUrls, checkedAt, serverNow, baseline }: { items: FoundItem[]; trackedUrls: string[]; checkedAt: string; serverNow: number; baseline: string }) {
  const router = useRouter();
  const mounted = useMounted();
  const [source, setSource] = useState("all");
  const [onlyNew, setOnlyNew] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(60);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [tracked, setTracked] = useState(() => new Set(trackedUrls));
  const [adding, setAdding] = useState("");

  const isNew = (item: FoundItem) => item.firstSeen > baseline && serverNow - Date.parse(item.firstSeen) < WEEK;

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const item of items) for (const s of new Set(item.sources)) c[s] = (c[s] ?? 0) + 1;
    return c;
  }, [items]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((i) => source === "all" || i.sources.includes(source))
      .filter((i) => !onlyNew || isNew(i))
      .filter((i) => !q || `${i.name} ${i.organizer} ${i.location}`.toLowerCase().includes(q))
      .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || (a.end || "9").localeCompare(b.end || "9"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, source, onlyNew, query]);

  async function refresh() {
    setRefreshing(true);
    setMessage("Checking Devpost, WeMakeDevs, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons. This takes up to a minute…");
    try {
      const r = await api<{ total: number; newCount: number }>("/api/found", { method: "POST" });
      setMessage(`${r.newCount} new. ${r.total} open hackathons listed.`);
      router.refresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function track(item: FoundItem) {
    setAdding(item.id);
    try {
      await api("/api/hackathons", {
        body: {
          url: item.url,
          name: item.name,
          startAt: toIso(item.start, false),
          endAt: toIso(item.end, true),
          registerBy: regBefore(toIso(item.registerBy, true), toIso(item.end, true)),
          remindEveryDays: 3,
          status: "not_submitted",
          notes: item.notes,
          source: item.sources[0] ?? "manual",
        },
      });
      setTracked((s) => new Set(s).add(canonicalEventUrl(item.url)));
      router.refresh();
    } catch (e) {
      setMessage(`${item.name}: ${(e as Error).message}`);
    } finally {
      setAdding("");
    }
  }

  return (
    <div className="found">
      <div className="toolbar">
        <input type="search" placeholder="Search hackathons" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search" />
        <label className="check">
          <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> New this week
        </label>
        <button className="button secondary" onClick={refresh} disabled={refreshing}>
          {refreshing ? <Loader2 className="spin" size={16} /> : <RefreshCw size={16} />} Check now
        </button>
      </div>
      <p className="muted small">
        Checked automatically every day. Last check: {mounted ? formatDate(checkedAt) : "…"}.
        {message && <> {message}</>}
      </p>
      <div className="chips scroll">
        {["all", ...SOURCES].map((s) => (
          <button key={s} className={`chip ${source === s ? "active" : ""}`} onClick={() => setSource(s)}>
            {s === "all" ? "All" : sourceName(s)} <span className="count">{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      <ul className="found-list">
        {list.slice(0, limit).map((item) => {
          const done = tracked.has(canonicalEventUrl(item.url));
          return (
            <li key={item.id} className="found-item">
              <div>
                <a href={item.url} target="_blank" rel="noreferrer" className="name">
                  {item.name} <ExternalLink size={13} aria-hidden />
                </a>
                <div className="meta">
                  {isNew(item) && <span className="tag new">New</span>}
                  {item.sources.map((s) => (
                    <span key={s} className="tag">{sourceName(s)}</span>
                  ))}
                  <span className="muted small">
                    {item.end ? `Ends ${mounted ? formatDate(toIso(item.end, true), item.end.length > 10) : item.end}` : "Dates not announced"}
                    {item.location && ` · ${item.location}`}
                    {item.format && item.format !== "Not specified" && item.format !== item.location && ` · ${item.format}`}
                  </span>
                </div>
              </div>
              {done ? (
                <span className="tag done"><Check size={12} aria-hidden /> Tracking</span>
              ) : item.end ? (
                <button className="button small outline" onClick={() => track(item)} disabled={adding === item.id}>
                  {adding === item.id ? <Loader2 className="spin" size={14} /> : <Plus size={14} />} Track
                </button>
              ) : (
                <Link className="button small ghost" href={`/?url=${encodeURIComponent(item.url)}`}>
                  <Plus size={14} /> Add dates
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {list.length > limit && (
        <button className="button secondary center" onClick={() => setLimit((l) => l + 60)}>
          Show more ({list.length - limit} left)
        </button>
      )}
      {list.length === 0 && <p className="empty">No hackathons match.</p>}
    </div>
  );
}
