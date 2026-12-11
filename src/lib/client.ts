"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export const DEVICE_KEY = "hacktrack-device";
export const MEMBER_KEY = "hacktrack-member";

/** A random id for this browser, made once. Votes and history tell devices apart by it. */
export function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/** Who this device says it is: sent with every change so history can name them. */
function whoHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  return {
    "x-hacktrack-device": deviceId(),
    "x-hacktrack-member": encodeURIComponent(localStorage.getItem(MEMBER_KEY) ?? ""),
  };
}

export async function api<T = unknown>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: { ...whoHeaders(), ...(init?.body ? { "Content-Type": "application/json" } : {}) },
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

const MAX_IMAGE_SIDE = 1600;
const UPLOAD_LIMIT = 3 * 1024 * 1024;
const KEEP_AS_IS = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/**
 * Shrinks a picture in the browser before upload: at most 1600 px on the long side, WebP
 * (JPEG where the browser cannot write WebP). Keeps the original when that is already smaller.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  if (file.type === "image/gif" && file.size <= UPLOAD_LIMIT) return file; // Keeps the animation.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser cannot read that image. Use a PNG, JPEG or WebP picture.");
  }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare the image.");
  const encode = (type: string, background?: string) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  };
  let blob = await encode("image/webp");
  // Safari writes PNG when asked for WebP. JPEG has no transparency, so paint white behind it.
  if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg", "#ffffff");
  bitmap.close();
  if (scale === 1 && KEEP_AS_IS.includes(file.type) && (!blob || file.size <= blob.size)) blob = file;
  if (!blob) throw new Error("This browser cannot prepare the image.");
  if (blob.size > UPLOAD_LIMIT) throw new Error("The image is still too large after shrinking. Use a smaller one.");
  return blob;
}

/** Uploads a picture for a hackathon's notes and returns its id. */
export async function uploadImage(blob: Blob) {
  const response = await fetch("/api/images", {
    method: "POST",
    headers: { "Content-Type": blob.type || "application/octet-stream" },
    body: blob,
  });
  const data = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (response.status === 401) window.location.href = "/login";
  if (!response.ok || !data.id) throw new Error(data.error || `Image upload failed (${response.status}).`);
  return data.id;
}
