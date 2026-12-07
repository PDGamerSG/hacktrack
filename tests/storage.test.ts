import assert from "node:assert/strict";
import { test } from "node:test";
import { connectPostgres, createDocumentTable } from "../src/lib/postgres.ts";
import { readDoc, strongEtag, updateDoc } from "../src/lib/storage.ts";

test("weak ETags from Blob get() become strong for ifMatch", () => {
  assert.equal(strongEtag('W/"175b5c4c42ae9ee90ab21a2f4930cd32"'), '"175b5c4c42ae9ee90ab21a2f4930cd32"');
  assert.equal(strongEtag('"abc"'), '"abc"');
});

const testDatabaseUrl = process.env.HACKTRACK_TEST_DATABASE_URL;

test("Postgres retains both updates when writers share a document version", { skip: !testDatabaseUrl }, async () => {
  if (!testDatabaseUrl) return;
  process.env.DATABASE_URL = testDatabaseUrl;
  const sql = connectPostgres(testDatabaseUrl);
  try {
    await createDocumentTable(sql);
    for (const exists of [false, true]) {
      const name = `concurrent-${crypto.randomUUID()}`;
      const fallback = () => ({ count: 0 });
      try {
        if (exists) await updateDoc(name, fallback, () => undefined);
        const ready = Promise.withResolvers<void>();
        let calls = 0;
        const increment = () => updateDoc(name, fallback, async (doc) => {
          if (++calls === 2) ready.resolve();
          await ready.promise;
          return ++doc.count;
        });

        const results = await Promise.all([increment(), increment()]);
        assert.deepEqual(results.map(({ result }) => result).sort(), [1, 2]);
        assert.deepEqual(await readDoc(name, fallback), { count: 2 });
      } finally {
        await sql`DELETE FROM hacktrack_documents WHERE name = ${name}`;
      }
    }
  } finally {
    await sql.end();
  }
});
