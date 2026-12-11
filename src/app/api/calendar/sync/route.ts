import { NextResponse } from "next/server";
import { listHackathons } from "@/lib/db";
import { calendarConfig, syncAll } from "@/lib/gcal";

export const maxDuration = 120;

/** Writes every current hackathon to the calendar: for the first sync, or to repair it. */
export async function POST() {
  if (!calendarConfig()) return NextResponse.json({ error: "Google Calendar is not set up. Add GOOGLE_CALENDAR_ID and GOOGLE_SERVICE_ACCOUNT_JSON in Vercel." }, { status: 400 });
  const result = await syncAll(await listHackathons());
  return NextResponse.json(result, { status: result.failed && !result.synced ? 502 : 200 });
}
