import { canonicalEventUrl } from "./catalog.ts";
import {
  emptyDatabase,
  type Database,
  type Hackathon,
  type HackathonInput,
  type PushSubscriptionRecord,
} from "./model.ts";
import { readDoc, updateDoc } from "./storage.ts";

const DOC = "db";

function normalize(db: Database): Database {
  const base = emptyDatabase();
  return {
    ...base,
    ...db,
    hackathons: db.hackathons ?? [],
    subscriptions: db.subscriptions ?? [],
    settings: { ...base.settings, ...db.settings },
  };
}

export const readDatabase = async () => normalize(await readDoc<Database>(DOC, emptyDatabase));

export const writeDatabase = <R>(change: (db: Database) => R | Promise<R>) =>
  updateDoc<Database, R>(DOC, emptyDatabase, (db) => {
    const normalized = normalize(db);
    Object.assign(db, normalized);
    return change(db);
  });

export async function listHackathons() {
  return (await readDatabase()).hackathons;
}

export function findByUrl(list: Hackathon[], url: string) {
  const key = canonicalEventUrl(url);
  return key ? list.find((h) => canonicalEventUrl(h.url) === key) : undefined;
}

export async function addHackathon(input: HackathonInput) {
  const { result } = await writeDatabase((db) => {
    const existing = findByUrl(db.hackathons, input.url);
    if (existing) return { duplicate: true as const, hackathon: existing };
    const now = new Date().toISOString();
    const hackathon: Hackathon = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      lastRemindedAt: "",
    };
    db.hackathons.push(hackathon);
    return { duplicate: false as const, hackathon };
  });
  return result;
}

export async function updateHackathon(id: string, patch: Partial<HackathonInput>) {
  const { result } = await writeDatabase((db) => {
    const h = db.hackathons.find((item) => item.id === id);
    if (!h) return { error: "Hackathon not found.", status: 404 } as const;
    const startAt = patch.startAt ?? h.startAt;
    const endAt = patch.endAt ?? h.endAt;
    if (startAt && Date.parse(startAt) > Date.parse(endAt))
      return { error: "The start must be before the end.", status: 400 } as const;
    const deadlineMoved = patch.endAt && patch.endAt !== h.endAt;
    Object.assign(h, patch, { updatedAt: new Date().toISOString() });
    if (deadlineMoved || patch.remindEveryDays !== undefined) h.lastRemindedAt = "";
    return { hackathon: h } as const;
  });
  return result;
}

export async function deleteHackathon(id: string) {
  const { result } = await writeDatabase((db) => {
    const before = db.hackathons.length;
    db.hackathons = db.hackathons.filter((h) => h.id !== id);
    return before !== db.hackathons.length;
  });
  return result;
}

export async function saveSubscription(sub: Omit<PushSubscriptionRecord, "createdAt">) {
  await writeDatabase((db) => {
    db.subscriptions = db.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
    db.subscriptions.push({ ...sub, createdAt: new Date().toISOString() });
  });
}

export async function removeSubscriptions(endpoints: string[]) {
  if (!endpoints.length) return;
  const gone = new Set(endpoints);
  await writeDatabase((db) => {
    db.subscriptions = db.subscriptions.filter((s) => !gone.has(s.endpoint));
  });
}
