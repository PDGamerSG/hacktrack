export const AUTH_COOKIE = "hacktrack_auth";

/** Session token derived from the shared site password. Changing the password signs everyone out. */
export async function sessionToken(password: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("hacktrack-session-v1"));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sitePassword() {
  return process.env.SITE_PASSWORD ?? "";
}

/**
 * The password gate is on only when SITE_PASSWORD is set. Without it, anyone who
 * can reach the site can see and edit the list (fine locally; set it before sharing a deploy).
 */
export const passwordRequired = () => Boolean(sitePassword());

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isAuthenticated(cookieValue: string | undefined) {
  const password = sitePassword();
  if (!password || !cookieValue) return false;
  return safeEqual(cookieValue, await sessionToken(password));
}
