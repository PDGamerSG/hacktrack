import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/auth";
import { refreshFound } from "@/lib/discovery";
import { sendDueReminders } from "@/lib/push";

export const maxDuration = 300;

/** Daily cron job (Render Cron Job, or Vercel Cron), once a day: pull new hackathons, then send due reminders. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(header, `Bearer ${secret}`))
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  let newEvents: Awaited<ReturnType<typeof refreshFound>>["newEvents"] = [];
  let discovery = "ok";
  try {
    ({ newEvents } = await refreshFound());
  } catch (error) {
    discovery = error instanceof Error ? error.message : "failed";
  }
  const reminders = await sendDueReminders(newEvents);
  return NextResponse.json({ discovery, ...reminders });
}
