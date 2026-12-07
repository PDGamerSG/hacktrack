import { NextResponse } from "next/server";
import { readDatabase } from "@/lib/db";
import { pushConfigured } from "@/lib/push";

/** Public deploy check. Reports only whether things are configured, never data. */
export async function GET() {
  let storage = false;
  try {
    await readDatabase();
    storage = true;
  } catch {
    storage = false;
  }
  return NextResponse.json({
    ok: storage && Boolean(process.env.SITE_PASSWORD),
    storage,
    passwordSet: Boolean(process.env.SITE_PASSWORD),
    push: pushConfigured(),
    cronSecretSet: Boolean(process.env.CRON_SECRET),
  });
}
