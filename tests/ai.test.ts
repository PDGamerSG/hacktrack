import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { aiErrorMessage, askModel, safeEndpoint } from "../src/lib/ai.ts";
import { describeAi, missingSetting, resolveAi, type AiConfig, type AiSettings } from "../src/lib/ai-providers.ts";

const settings = (over: Partial<AiSettings>): AiSettings => ({ provider: "openai", apiKey: "", secretKey: "", model: "", endpoint: "", region: "", ...over });
const config = (over: Partial<AiSettings>): AiConfig => {
  const c = resolveAi({ ai: settings(over) }, {});
  assert.ok(c, "config should resolve");
  return c;
};

test("ai: the old Claude key still works, and a saved setup beats the environment", () => {
  assert.equal(resolveAi({ anthropicApiKey: "" }, {}), null);
  const legacy = resolveAi({ anthropicApiKey: "sk-ant-x" }, {});
  assert.equal(legacy?.provider, "anthropic");
  assert.equal(legacy?.modelId, "claude-opus-5-5");
  assert.equal(legacy?.source, "saved");
  const saved = resolveAi({ ai: settings({ provider: "google", apiKey: "AIza1" }), anthropicApiKey: "sk-ant-x" }, { OPENAI_API_KEY: "sk-env" });
  assert.equal(saved?.provider, "google");
  assert.equal(saved?.modelId, "gemini-3.5-flash");
});

test("ai: environment variables, by AI_PROVIDER or the first key found", () => {
  assert.equal(resolveAi({}, { OPENAI_API_KEY: "sk-1", GEMINI_API_KEY: "g" })?.provider, "openai");
  assert.equal(resolveAi({}, { GEMINI_API_KEY: "g" })?.provider, "google");
  const bedrock = resolveAi({}, { AI_PROVIDER: "bedrock", AWS_ACCESS_KEY_ID: "AKIA1", AWS_SECRET_ACCESS_KEY: "s", AWS_REGION: "eu-west-1", AI_MODEL: "amazon.nova-lite-v1:0" });
  assert.deepEqual([bedrock?.provider, bedrock?.apiKey, bedrock?.secretKey, bedrock?.region, bedrock?.modelId, bedrock?.source], ["bedrock", "AKIA1", "s", "eu-west-1", "amazon.nova-lite-v1:0", "server"]);
  assert.equal(resolveAi({}, { AI_PROVIDER: "azure", AZURE_API_KEY: "k", AZURE_RESOURCE_NAME: "res" }), null, "Azure needs a deployment name");
  assert.equal(resolveAi({}, { AI_PROVIDER: "azure", AZURE_API_KEY: "k", AZURE_RESOURCE_NAME: "res", AI_MODEL: "dep" })?.endpoint, "res");
  // A broken saved setup falls back to the environment.
  assert.equal(resolveAi({ ai: settings({ provider: "compatible", apiKey: "k" }) }, { OPENAI_API_KEY: "sk-1" })?.source, "server");
});

test("ai: what each service still needs", () => {
  assert.equal(missingSetting(settings({})), "Add the OpenAI API key.");
  assert.equal(missingSetting(settings({ provider: "azure", apiKey: "k" })), "Add the resource name or endpoint url.");
  assert.equal(missingSetting(settings({ provider: "azure", apiKey: "k", endpoint: "r" })), "Add the deployment name.");
  assert.equal(missingSetting(settings({ provider: "compatible", apiKey: "k", endpoint: "https://api.groq.com/openai/v1" })), "Add the model.");
  assert.equal(missingSetting(settings({ provider: "bedrock", apiKey: "k", region: "us-east-1" })), "");
});

test("ai: the status shown in Settings never contains the key", () => {
  const status = describeAi(config({ provider: "openai", apiKey: "sk-secret-value-1234" }));
  assert.equal(status.keyHint, "…1234");
  assert.ok(!JSON.stringify(status).includes("secret-value"));
  assert.equal(describeAi(null).configured, false);
});

test("ai: custom endpoints must be public https", () => {
  assert.equal(safeEndpoint("https://api.groq.com/openai/v1/"), "https://api.groq.com/openai/v1");
  assert.equal(safeEndpoint("http://api.groq.com/openai/v1"), null);
  assert.equal(safeEndpoint("https://localhost:11434/v1"), null);
  assert.equal(safeEndpoint("https://10.0.0.5/v1"), null);
  assert.equal(safeEndpoint("https://user:pw@api.example.com"), null);
});

/** Replaces fetch for one call and records the requests. */
async function withFetch<T>(reply: (url: string, init: RequestInit) => Response, run: () => Promise<T>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init: init ?? {} });
    return reply(url, init ?? {});
  }) as typeof fetch;
  try {
    return { result: await run(), calls };
  } finally {
    globalThis.fetch = real;
  }
}

const schema = z.object({ reply: z.string() });
const ask = (c: AiConfig) => askModel(c, { schema, system: "Check.", prompt: "Say ok.", maxTokens: 50, timeoutMs: 5000 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("ai: OpenAI-compatible services get the schema spelled out and a bearer key", async () => {
  const c = config({ provider: "compatible", apiKey: "gsk_test", endpoint: "https://api.groq.com/openai/v1", model: "llama-x" });
  const { result, calls } = await withFetch(
    () =>
      json({
        id: "1",
        object: "chat.completion",
        created: 1,
        model: "llama-x",
        choices: [{ index: 0, message: { role: "assistant", content: '{"reply":"ok"}' }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
    () => ask(c),
  );
  assert.deepEqual(result, { reply: "ok" });
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(new Headers(calls[0].init.headers).get("authorization"), "Bearer gsk_test");
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.model, "llama-x");
  assert.match(body.messages[0].content, /JSON schema[\s\S]*"reply"/);
});

test("ai: Gemini is called with its key and model", async () => {
  const c = config({ provider: "google", apiKey: "AIza-test" });
  const { result, calls } = await withFetch(
    () =>
      json({
        candidates: [{ content: { role: "model", parts: [{ text: '{"reply":"ok"}' }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
      }),
    () => ask(c),
  );
  assert.deepEqual(result, { reply: "ok" });
  assert.match(calls[0].url, /models\/gemini-3\.5-flash:generateContent$/);
  assert.equal(new Headers(calls[0].init.headers).get("x-goog-api-key"), "AIza-test");
});

test("ai: errors name the service: bad key, unknown model, rate limit", async () => {
  const c = config({ provider: "openai", apiKey: "sk-bad" });
  const fail = (status: number) => withFetch(() => json({ error: { message: "nope", type: "x" } }, status), () => ask(c));
  await assert.rejects(fail(401), /ChatGPT rejected the API key\./);
  await assert.rejects(fail(404), /ChatGPT does not know the model “gpt-5\.4-mini”/);
  await assert.rejects(fail(429), /ChatGPT is rate limited/);
  const gemini = config({ provider: "google", apiKey: "AIza-bad" });
  await assert.rejects(
    withFetch(() => json({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }, 400), () => ask(gemini)),
    /Gemini rejected the API key: API key not valid/,
  );
  assert.equal(aiErrorMessage({ provider: "bedrock", modelId: "m" }, new Error("The operation was aborted due to timeout")), "Bedrock took too long to answer.");
});
