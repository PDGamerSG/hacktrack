import { NextResponse, type NextRequest } from "next/server";
import { safeEndpoint } from "@/lib/ai";
import { describeAi, isProvider, missingSetting, PROVIDER_INFO, resolveAi, type AiSettings } from "@/lib/ai-providers";
import { readDatabase, writeDatabase } from "@/lib/db";

export async function GET() {
  return NextResponse.json(describeAi(resolveAi((await readDatabase()).settings)));
}

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
const text = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Saves the AI service: { ai: { provider, apiKey, secretKey, model, endpoint, region } }, or { ai: null }
 * to remove it. An empty apiKey (or secretKey) keeps the saved one when the provider stays the same.
 */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { ai?: unknown };
  if (body.ai === null) {
    const { doc } = await writeDatabase((db) => {
      db.settings.ai = null;
      db.settings.anthropicApiKey = "";
    });
    return NextResponse.json(describeAi(resolveAi(doc.settings)));
  }
  const input = (body.ai && typeof body.ai === "object" ? body.ai : null) as Record<string, unknown> | null;
  if (!input || !isProvider(input.provider)) return bad("Pick an AI service.");
  const provider = input.provider;
  const next: AiSettings = {
    provider,
    apiKey: text(input.apiKey, 4000),
    secretKey: provider === "bedrock" ? text(input.secretKey, 200) : "",
    model: text(input.model, 200),
    endpoint: PROVIDER_INFO[provider].endpoint ? text(input.endpoint, 300) : "",
    region: provider === "bedrock" ? text(input.region, 40) || "us-east-1" : "",
  };

  if (next.apiKey && provider === "anthropic" && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(next.apiKey)) return bad("That does not look like a Claude API key (sk-ant-…).");
  if (next.apiKey && provider === "openai" && !/^sk-[A-Za-z0-9_-]{20,}$/.test(next.apiKey)) return bad("That does not look like an OpenAI API key (sk-…).");
  if (/\s/.test(next.apiKey) || /\s/.test(next.secretKey)) return bad("Keys cannot contain spaces.");
  if (/\s/.test(next.model)) return bad("The model name cannot contain spaces.");
  if (provider === "compatible" && next.endpoint && !safeEndpoint(next.endpoint)) return bad("The base URL must be a public https address.");
  if (provider === "azure" && next.endpoint && !(next.endpoint.startsWith("http") ? safeEndpoint(next.endpoint) : /^[a-z0-9][a-z0-9-]{1,62}$/i.test(next.endpoint)))
    return bad("Enter the Azure resource name (letters, digits, hyphens) or its https endpoint.");
  if (provider === "bedrock" && !/^[a-z]{2}(-[a-z]+)+-\d$/.test(next.region)) return bad("Enter an AWS region such as us-east-1.");

  const { doc, result } = await writeDatabase((db) => {
    const current = db.settings.ai ?? (db.settings.anthropicApiKey ? { provider: "anthropic" as const, apiKey: db.settings.anthropicApiKey, secretKey: "" } : null);
    const same = current?.provider === provider;
    const merged: AiSettings = {
      ...next,
      apiKey: next.apiKey || (same ? current.apiKey : ""),
      // A new access key id needs its own secret; a new Bedrock API key needs none.
      secretKey: next.secretKey || (same && !next.apiKey ? current.secretKey : ""),
    };
    const missing = missingSetting(merged);
    if (missing) return missing;
    db.settings.ai = merged;
    db.settings.anthropicApiKey = "";
    return "";
  });
  if (result) return bad(result);
  return NextResponse.json(describeAi(resolveAi(doc.settings)));
}
