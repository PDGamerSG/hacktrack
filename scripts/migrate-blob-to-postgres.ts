import { get } from "@vercel/blob";
import { connectPostgres, createDocumentTable } from "../src/lib/postgres.ts";

const environment = process.argv[2];
const databaseUrl = process.env.DATABASE_URL;
const blobToken = process.env.BLOB_READ_WRITE_TOKEN;

if (!environment || !/^[a-z0-9_-]+$/.test(environment) || !databaseUrl || !blobToken) {
  throw new Error("Pass the source environment and set DATABASE_URL and BLOB_READ_WRITE_TOKEN.");
}

const documents = await Promise.all(["db", "found"].map(async (name) => {
  const path = `hacktrack/${environment}/${name}.json`;
  const source = await get(path, { access: "private", useCache: false, token: blobToken });
  if (source?.statusCode !== 200 || !source.stream) throw new Error(`Cannot read ${path}.`);
  const body = await new Response(source.stream).text();
  const data: unknown = JSON.parse(body);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${path} does not contain a JSON object.`);
  }
  return { name, body };
}));

const sql = connectPostgres(databaseUrl);
try {
  await createDocumentTable(sql);
  // Import both documents together. A retry can verify identical rows but cannot replace live data.
  await sql.begin(async (transaction) => {
    for (const { name, body } of documents) {
      await transaction`
        INSERT INTO hacktrack_documents (environment, name, data)
        VALUES (${environment}, ${name}, ${body}::text::jsonb)
        ON CONFLICT (environment, name) DO NOTHING
      `;
      const [row] = await transaction<{ matches: boolean }[]>`
        SELECT data = ${body}::text::jsonb AS matches
        FROM hacktrack_documents
        WHERE environment = ${environment} AND name = ${name}
        FOR UPDATE
      `;
      if (!row?.matches) throw new Error(`Postgres already contains a different ${environment}/${name} document.`);
    }
  });
  console.log(`Verified ${documents.length} ${environment} documents in Postgres.`);
} finally {
  await sql.end();
}
