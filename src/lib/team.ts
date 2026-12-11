/** The team: a fixed list of people. Everyone picks their own name from it instead of typing one. */

export interface Member {
  id: string;
  name: string;
  createdAt: string;
  /** Where reminder emails go. Empty: no emails for this person. */
  email?: string;
}

export const MAX_MEMBERS = 50;

/** Same person whatever the capitals or spaces: "Aditya " and "aditya" match. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function parseMemberName(body: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>).name : undefined;
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, 80) : "";
  if (!name) return { ok: false, error: "Write the person's name." };
  return { ok: true, name };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A change to a person: { name?, email? }. An empty email removes it. */
export function parseMemberPatch(body: unknown): { ok: true; value: { name?: string; email?: string } } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const value: { name?: string; email?: string } = {};
  if ("name" in b) {
    const parsed = parseMemberName(b);
    if (!parsed.ok) return parsed;
    value.name = parsed.name;
  }
  if ("email" in b) {
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (email && (email.length > 200 || !EMAIL.test(email))) return { ok: false, error: "That does not look like an email address." };
    value.email = email;
  }
  if (!Object.keys(value).length) return { ok: false, error: "Send a name or an email." };
  return { ok: true, value };
}

export const findMember = (team: Member[], idOrName: string) =>
  team.find((m) => m.id === idOrName) ?? team.find((m) => sameName(m.name, idOrName));
