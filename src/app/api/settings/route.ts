import { NextResponse, type NextRequest } from "next/server";
import { readDatabase, writeDatabase } from "@/lib/db";

const describe = (key: string) => ({
  hasKey: Boolean(key || process.env.ANTHROPIC_API_KEY),
  keySource: key ? "saved" : process.env.ANTHROPIC_API_KEY ? "server" : "none",
  keyHint: key ? `…${key.slice(-4)}` : "",
});

export async function GET() {
  return NextResponse.json(describe((await readDatabase()).settings.anthropicApiKey));
}

export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { anthropicApiKey?: unknown };
  if (typeof body.anthropicApiKey !== "string") return NextResponse.json({ error: "Send anthropicApiKey." }, { status: 400 });
  const key = body.anthropicApiKey.trim();
  if (key && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key))
    return NextResponse.json({ error: "That does not look like a Claude API key (sk-ant-…)." }, { status: 400 });
  const { doc } = await writeDatabase((db) => {
    db.settings.anthropicApiKey = key;
  });
  return NextResponse.json(describe(doc.settings.anthropicApiKey));
}
