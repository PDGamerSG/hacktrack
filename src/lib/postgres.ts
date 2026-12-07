import postgres from "postgres";

export function connectPostgres(url: string) {
  const sslmode = new URL(url).searchParams.get("sslmode");
  return postgres(url, {
    ...(sslmode === "require" && { ssl: "verify-full" }),
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
    prepare: false,
  });
}

export async function createDocumentTable(sql: postgres.Sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS hacktrack_documents (
      environment text NOT NULL,
      name text NOT NULL,
      data jsonb NOT NULL,
      revision uuid NOT NULL DEFAULT gen_random_uuid(),
      PRIMARY KEY (environment, name)
    )
  `;
}
