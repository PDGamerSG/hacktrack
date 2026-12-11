import { NextResponse } from "next/server";
import { calendarConfig } from "@/lib/gcal";

/** Whether the Google Calendar sync is set up, and with which calendar and service account. */
export async function GET() {
  const config = calendarConfig();
  return NextResponse.json(config ? { configured: true, calendarId: config.calendarId, serviceAccount: config.account.client_email } : { configured: false });
}
