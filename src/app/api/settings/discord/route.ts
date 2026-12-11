import { NextResponse, type NextRequest } from "next/server";
import { readDatabase, writeDatabase } from "@/lib/db";
import { digestLines, parseDiscordWebhook, sendDiscord } from "@/lib/digest";

const describe = (url: string) => ({ hasWebhook: Boolean(url), webhookHint: url ? `…${url.slice(-6)}` : "" });

export async function GET() {
  return NextResponse.json(describe((await readDatabase()).settings.discordWebhook));
}

/** Saves the Discord webhook for the daily digest: { url }. Empty removes it. */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { url?: unknown };
  const parsed = parseDiscordWebhook(body.url);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { doc } = await writeDatabase((db) => {
    db.settings.discordWebhook = parsed.url;
  });
  return NextResponse.json(describe(doc.settings.discordWebhook));
}

/** Sends a test message: today's digest if there is one, else a hello. */
export async function POST() {
  const db = await readDatabase();
  if (!db.settings.discordWebhook) return NextResponse.json({ error: "Save a webhook first." }, { status: 400 });
  const lines = digestLines(db);
  try {
    await sendDiscord(db.settings.discordWebhook, lines.length ? `**Hacktrack digest (test)**\n${lines.join("\n")}` : "Hacktrack is connected. The daily digest will post here when something needs attention.");
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }
  return NextResponse.json({ ok: true, lines: lines.length });
}
