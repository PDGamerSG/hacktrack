import { NextResponse } from "next/server";
import { readDatabase } from "@/lib/db";
import { emailConfig, recipients, reminderEmail, reminderItems, sendEmail } from "@/lib/email";

/** Sends the reminder email now, to check the setup. With nothing coming up, sends a short test. */
export async function POST() {
  const config = emailConfig();
  if (!config) return NextResponse.json({ error: "Email is not set up. Add RESEND_API_KEY in Vercel." }, { status: 400 });
  const db = await readDatabase();
  const to = recipients(db.team);
  if (!to.length) return NextResponse.json({ error: "Nobody on the team has an email address yet. Add one under Team." }, { status: 400 });
  const items = reminderItems(db.hackathons);
  const base = new URL(process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost")).origin;
  const message = items.length
    ? reminderEmail(items, base)
    : { subject: "Hacktrack: test email", text: "Reminder emails are set up. Nothing is coming up today.", html: "<p>Reminder emails are set up. Nothing is coming up today.</p>" };
  try {
    await sendEmail(config, to, message);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }
  return NextResponse.json({ to: to.length, items: items.length });
}
