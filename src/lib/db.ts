import { canonicalEventUrl } from "./catalog.ts";
import {
  emptyDatabase,
  type Database,
  type Hackathon,
  type HackathonInput,
  type PushSubscriptionRecord,
} from "./model.ts";
import { imageDocName, type ImageType, type StoredImage } from "./images.ts";
import { createDoc, deleteDoc, readDoc, updateDoc } from "./storage.ts";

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
    const registerBy = patch.registerBy ?? h.registerBy ?? "";
    if (registerBy && Date.parse(registerBy) > Date.parse(endAt))
      return { error: "Registration must close before the hackathon ends.", status: 400 } as const;
    const deadlineMoved = patch.endAt && patch.endAt !== h.endAt;
    const oldImage = h.notesImage ?? "";
    const removedImage = patch.notesImage !== undefined && patch.notesImage !== oldImage ? oldImage : "";
    Object.assign(h, patch, { updatedAt: new Date().toISOString() });
    if (deadlineMoved || patch.remindEveryDays !== undefined) h.lastRemindedAt = "";
    return { hackathon: h, removedImage } as const;
  });
  // Delete after the write commits: `change` may run more than once.
  if ("removedImage" in result && result.removedImage) await dropImage(result.removedImage);
  return result;
}

/** Saves the drag-and-drop order: each listed id gets its index as its position. */
export async function reorderHackathons(ids: string[]) {
  const { result } = await writeDatabase((db) => {
    const index = new Map(ids.map((id, i) => [id, i]));
    let changed = 0;
    for (const h of db.hackathons) {
      const position = index.get(h.id);
      if (position === undefined || h.position === position) continue;
      h.position = position;
      changed++;
    }
    return changed;
  });
  return result;
}

export async function deleteHackathon(id: string) {
  const { result: removed } = await writeDatabase((db) => {
    const found = db.hackathons.find((h) => h.id === id);
    db.hackathons = db.hackathons.filter((h) => h.id !== id);
    return found;
  });
  if (removed?.notesImage) await dropImage(removed.notesImage);
  return Boolean(removed);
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

/** Pictures live in their own documents so the shared database stays small. */
export async function saveImage(type: ImageType, bytes: Uint8Array) {
  const id = crypto.randomUUID();
  const image: StoredImage = { type, data: Buffer.from(bytes).toString("base64"), createdAt: new Date().toISOString() };
  await createDoc(imageDocName(id), image);
  return id;
}

export const readImage = (id: string) => readDoc<StoredImage | null>(imageDocName(id), () => null);

export const deleteImage = (id: string) => deleteDoc(imageDocName(id));

/** Cleanup after a committed change. A leftover picture is harmless, so a failure must not fail the request. */
async function dropImage(id: string) {
  await deleteImage(id).catch((error) => console.warn(`Could not delete image ${id}:`, error));
}

export async function imageInUse(id: string) {
  return (await listHackathons()).some((h) => h.notesImage === id);
}
