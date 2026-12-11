import { promises as fs } from "node:fs";
import path from "node:path";
import { BlobPreconditionFailedError, del, get, put } from "@vercel/blob";
import { connectPostgres } from "./postgres.ts";

/**
 * Small JSON document store shared by every visitor.
 * Production uses Postgres. Other environments can still use Blob or local files.
 */
const env = process.env.VERCEL_ENV ?? "development";
const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const blobPath = (name: string) => `hacktrack/${env}/${name}.json`;
const filePath = (name: string) => path.join(process.cwd(), ".data", `${env}-${name}.json`);
type Sql = ReturnType<typeof connectPostgres>;
let connection: Sql | undefined;

function postgresConnection() {
  const url = process.env.DATABASE_URL;
  if (url) return (connection ??= connectPostgres(url));
  if (process.env.VERCEL && env === "production")
    throw new Error("Storage is not configured. Set DATABASE_URL for production.");
}

/**
 * `get()` returns a weak ETag (`W/"…"`) when the response is compressed, but
 * `put({ ifMatch })` only accepts the strong form, so every conditional write failed.
 */
export const strongEtag = (etag: string) => etag.replace(/^W\//, "");

interface Loaded<T> {
  data: T | null;
  version: string | null;
}

async function load<T>(name: string, sql?: Sql): Promise<Loaded<T>> {
  if (sql) {
    const [row] = await sql<Loaded<T>[]>`
      SELECT data, revision AS version
      FROM hacktrack_documents
      WHERE environment = ${env} AND name = ${name}
    `;
    return row ?? { data: null, version: null };
  }
  if (blobEnabled()) {
    const result = await get(blobPath(name), { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return { data: null, version: null };
    const text = await new Response(result.stream).text();
    return { data: JSON.parse(text) as T, version: strongEtag(result.blob.etag) };
  }
  if (process.env.VERCEL) throw new Error("Storage is not configured. Connect a Vercel Blob store to this project.");
  try {
    return { data: JSON.parse(await fs.readFile(filePath(name), "utf8")) as T, version: "local" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { data: null, version: null };
    throw error;
  }
}

async function save<T>(name: string, data: T, version: string | null, sql?: Sql) {
  const body = JSON.stringify(data);
  if (sql) {
    // The revision check prevents a writer from replacing a concurrent update.
    const updated = version === null
      ? await sql`
          INSERT INTO hacktrack_documents (environment, name, data)
          VALUES (${env}, ${name}, ${body}::text::jsonb)
          ON CONFLICT (environment, name) DO NOTHING
          RETURNING revision
        `
      : await sql`
          UPDATE hacktrack_documents
          SET data = ${body}::text::jsonb, revision = gen_random_uuid()
          WHERE environment = ${env} AND name = ${name} AND revision = ${version}
          RETURNING revision
        `;
    return updated.length === 1;
  }
  if (blobEnabled()) {
    try {
      await put(blobPath(name), body, {
        access: "private",
        contentType: "application/json",
        addRandomSuffix: false,
        cacheControlMaxAge: 60,
        ...(version ? { allowOverwrite: true, ifMatch: version } : { allowOverwrite: false }),
      });
    } catch (error) {
      const conflict =
        error instanceof BlobPreconditionFailedError ||
        (!version && error instanceof Error && /already exists/i.test(error.message));
      if (!conflict) throw error;
      return false;
    }
    return true;
  }
  await fs.mkdir(path.dirname(filePath(name)), { recursive: true });
  await fs.writeFile(filePath(name), body);
  return true;
}

export async function readDoc<T>(name: string, fallback: () => T): Promise<T> {
  return (await load<T>(name, postgresConnection())).data ?? fallback();
}

/** Read-modify-write with optimistic concurrency. `change` may run more than once. */
export async function updateDoc<T, R = void>(
  name: string,
  fallback: () => T,
  change: (doc: T) => R | Promise<R>,
): Promise<{ doc: T; result: R }> {
  const sql = postgresConnection();
  const attempt = async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, version } = await load<T>(name, sql);
      const doc = data ?? fallback();
      const result = await change(doc);
      if (await save(name, doc, version, sql)) return { doc, result };
      if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 300));
    }
    throw new Error("Could not save after several attempts. Try again.");
  };
  return sql || blobEnabled() ? attempt() : inTurn(attempt);
}

let fileQueue: Promise<unknown> = Promise.resolve();
/**
 * Local files have no revision check, so two writes at once would lose one of them.
 * In this process they take turns instead.
 */
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = fileQueue.then(task, task);
  fileQueue = run.catch(() => undefined);
  return run;
}

/** Writes a document that must not exist yet. */
export async function createDoc<T>(name: string, data: T) {
  if (!(await save(name, data, null, postgresConnection()))) throw new Error(`Document ${name} already exists.`);
}

export async function deleteDoc(name: string) {
  const sql = postgresConnection();
  if (sql) {
    await sql`DELETE FROM hacktrack_documents WHERE environment = ${env} AND name = ${name}`;
    return;
  }
  if (blobEnabled()) return del(blobPath(name));
  if (process.env.VERCEL) throw new Error("Storage is not configured. Connect a Vercel Blob store to this project.");
  await fs.rm(filePath(name), { force: true });
}
