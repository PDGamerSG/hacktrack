import { NextResponse, type NextRequest } from "next/server";
import { readDatabase } from "@/lib/db";
import { readFound } from "@/lib/discovery";
import { enrichUrl } from "@/lib/enrich";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { url?: unknown };
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const [db, found] = await Promise.all([readDatabase(), readFound()]);
  const apiKey = db.settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY || "";
  try {
    return NextResponse.json(await enrichUrl(url, apiKey, found.catalog.events));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not read that link." },
      { status: 422 },
    );
  }
}
