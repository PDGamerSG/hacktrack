import { NextResponse, type NextRequest } from "next/server";
import { applyExtractedRules, readDatabase } from "@/lib/db";
import { respond } from "@/lib/respond";
import { extractRules } from "@/lib/rules-extract";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 120;

/** Claude reads the hackathon page and fills in empty rules fields and missing prize tracks. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const db = await readDatabase();
  const h = db.hackathons.find((x) => x.id === id);
  if (!h) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  const apiKey = db.settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY || "";
  if (!apiKey) return NextResponse.json({ error: "Add a Claude API key in Settings first." }, { status: 400 });
  try {
    return respond(await applyExtractedRules(id, await extractRules(apiKey, h.url)));
  } catch (error) {
    return NextResponse.json({ error: `Could not read the rules: ${(error as Error).message}` }, { status: 502 });
  }
}
