/** The team: a fixed list of people. Everyone picks their own name from it instead of typing one. */

export interface Member {
  id: string;
  name: string;
  createdAt: string;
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

export const findMember = (team: Member[], idOrName: string) =>
  team.find((m) => m.id === idOrName) ?? team.find((m) => sameName(m.name, idOrName));
