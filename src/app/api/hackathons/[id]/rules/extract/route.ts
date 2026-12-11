import { NextResponse, type NextRequest } from "next/server";
import { resolveAi } from "@/lib/ai-providers";
import { applyExtractedRules, readDatabase } from "@/lib/db";
import { respond } from "@/lib/respond";
import { extractRules } from "@/lib/rules-extract";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 120;

/** The configured AI service reads the hackathon page and fills in empty rules fields and missing prize tracks. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const db = await readDatabase();
  const h = db.hackathons.find((x) => x.id === id);
  if (!h) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  const ai = resolveAi(db.settings);
  if (!ai) return NextResponse.json({ error: "Add an AI key in Settings first (Claude, ChatGPT, Gemini or another)." }, { status: 400 });
  try {
    return respond(await applyExtractedRules(id, await extractRules(ai, h.url)));
  } catch (error) {
    return NextResponse.json({ error: `Could not read the rules: ${(error as Error).message}` }, { status: 502 });
  }
}
