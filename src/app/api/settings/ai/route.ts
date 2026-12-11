import { NextResponse } from "next/server";
import { z } from "zod";
import { askModel } from "@/lib/ai";
import { PROVIDER_INFO, resolveAi } from "@/lib/ai-providers";
import { readDatabase } from "@/lib/db";

export const maxDuration = 60;

/** Sends a tiny request to the configured AI service, to check the key and model. */
export async function POST() {
  const ai = resolveAi((await readDatabase()).settings);
  if (!ai) return NextResponse.json({ error: "No AI service is set up yet." }, { status: 400 });
  const started = Date.now();
  try {
    const out = await askModel(ai, {
      schema: z.object({ reply: z.string() }),
      maxTokens: 200,
      timeoutMs: 30_000,
      system: "You answer connection checks.",
      prompt: 'Set "reply" to the word ok.',
    });
    return NextResponse.json({ ok: true, label: PROVIDER_INFO[ai.provider].label, model: ai.modelId, ms: Date.now() - started, reply: out.reply.slice(0, 40) });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }
}
