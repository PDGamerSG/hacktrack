"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  // Full reload: the session cookie changed.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (response.status === 401 && path !== "/api/login") window.location.href = "/login";
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

const noop = () => () => {};
/** False during server render and hydration, true afterwards. Use it before showing local times. */
export const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/** Current time, refreshed every minute. Starts from the server's time to keep hydration stable. */
export function useNow(serverNow: number) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** ISO -> value for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : "";
}

export function formatDate(iso: string, withTime = true) {
  if (!iso) return "Not set";
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}
