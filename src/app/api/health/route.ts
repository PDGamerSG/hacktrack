import { NextResponse } from "next/server";
import { readDatabase } from "@/lib/db";
import { emailConfig } from "@/lib/email";
import { calendarConfig } from "@/lib/gcal";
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
    ok: storage,
    storage,
    passwordSet: Boolean(process.env.SITE_PASSWORD),
    push: pushConfigured(),
    cronSecretSet: Boolean(process.env.CRON_SECRET),
    calendar: Boolean(calendarConfig()),
    email: Boolean(emailConfig()),
  });
}
