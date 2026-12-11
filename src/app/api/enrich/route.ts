import { NextResponse, type NextRequest } from "next/server";
import { resolveAi } from "@/lib/ai-providers";
import { readDatabase } from "@/lib/db";
import { readFound } from "@/lib/discovery";
import { enrichUrl } from "@/lib/enrich";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { url?: unknown };
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const [db, found] = await Promise.all([readDatabase(), readFound()]);
  try {
    return NextResponse.json(await enrichUrl(url, resolveAi(db.settings), found.catalog.events));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not read that link." },
      { status: 422 },
    );
  }
}
