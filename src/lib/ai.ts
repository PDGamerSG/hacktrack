/**
 * Asks the configured AI service for structured data. Claude goes through Anthropic's SDK (it can
 * fetch a page itself when the download failed); every other provider goes through the AI SDK.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { createAzure } from "@ai-sdk/azure";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, createGateway, generateText, LoadAPIKeyError, NoObjectGeneratedError, Output, RetryError, type LanguageModel } from "ai";
import { z } from "zod";
import { shortName, type AiConfig } from "./ai-providers.ts";
import { PRIVATE_HOST } from "./hosts.ts";

export interface AskRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxTokens: number;
  timeoutMs: number;
  /** Claude only: let it fetch the page itself (when our download failed). */
  webFetch?: boolean;
}

/** An https URL to a public host: the server calls it with the key. */
export function safeEndpoint(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || PRIVATE_HOST.test(url.hostname) || url.username || url.password) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function languageModel(c: AiConfig): LanguageModel {
  switch (c.provider) {
    case "openai":
      return createOpenAI({ apiKey: c.apiKey })(c.modelId);
    case "google":
      return createGoogleGenerativeAI({ apiKey: c.apiKey })(c.modelId);
    case "azure": {
      const url = c.endpoint.startsWith("http") ? safeEndpoint(c.endpoint) : null;
      if (c.endpoint.startsWith("http") && !url) throw new Error("The Azure endpoint must be an https address.");
      return createAzure(url ? { baseURL: url, apiKey: c.apiKey } : { resourceName: c.endpoint, apiKey: c.apiKey })(c.modelId);
    }
    case "bedrock":
      return createAmazonBedrock(
        c.secretKey ? { region: c.region, accessKeyId: c.apiKey, secretAccessKey: c.secretKey } : { region: c.region, apiKey: c.apiKey },
      )(c.modelId);
    case "gateway":
      return createGateway({ apiKey: c.apiKey })(c.modelId);
    case "compatible": {
      const url = safeEndpoint(c.endpoint);
      if (!url) throw new Error("The base URL must be a public https address.");
      return createOpenAICompatible({ name: "custom", baseURL: url, apiKey: c.apiKey })(c.modelId);
    }
    case "anthropic":
      throw new Error("Claude is called through Anthropic's SDK.");
  }
}

async function askClaude<T>(c: AiConfig, r: AskRequest<T>): Promise<T> {
  const client = new Anthropic({ apiKey: c.apiKey, timeout: r.timeoutMs, maxRetries: 1 });
  const response = await client.beta.messages.parse({
    model: c.modelId,
    max_tokens: r.maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(r.schema as z.ZodType<T> & z.ZodObject) },
    ...(r.webFetch ? { tools: [{ type: "web_fetch_20260209" as const, name: "web_fetch" as const, max_uses: 2 }] } : {}),
    system: r.system,
    messages: [{ role: "user", content: r.prompt }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to read this page.");
  if (!response.parsed_output) throw new Error("Claude returned nothing usable.");
  return response.parsed_output as T;
}

/** Asks the configured service and returns data that matches the schema. Throws a readable error. */
export async function askModel<T>(c: AiConfig, r: AskRequest<T>): Promise<T> {
  try {
    if (c.provider === "anthropic") return await askClaude(c, r);
    // OpenAI-compatible services do not all support JSON schemas: spell the shape out in the prompt too.
    const system =
      c.provider === "compatible" ? `${r.system}\n\nReply with only a JSON object matching this JSON schema:\n${JSON.stringify(z.toJSONSchema(r.schema))}` : r.system;
    const { output } = await generateText({
      model: languageModel(c),
      system,
      prompt: r.prompt,
      output: Output.object({ schema: r.schema }),
      maxOutputTokens: r.maxTokens,
      maxRetries: 1,
      timeout: r.timeoutMs,
    });
    return output as T;
  } catch (error) {
    throw new Error(aiErrorMessage(c, error));
  }
}

/** A short, readable reason, naming the service. */
export function aiErrorMessage(c: Pick<AiConfig, "provider" | "modelId">, caught: unknown): string {
  const name = shortName(c.provider);
  // After retries, the SDK wraps the last error.
  const error = RetryError.isInstance(caught) ? caught.lastError : caught;
  const status =
    error instanceof Anthropic.APIError ? error.status : APICallError.isInstance(error) ? error.statusCode : undefined;
  if (status === 401 || status === 403 || error instanceof Anthropic.AuthenticationError || LoadAPIKeyError.isInstance(error))
    return `${name} rejected the API key${status === 403 ? " (or it has no access to this model)" : ""}.`;
  if (status === 404) return `${name} does not know the model “${c.modelId}”. Check the model name in Settings.`;
  if (status === 429) return `${name} is rate limited or out of credit right now.`;
  if (NoObjectGeneratedError.isInstance(error)) return `${name} replied, but not with usable details.`;
  if (status) {
    // The service's own explanation, e.g. Gemini's "API key not valid" comes back as a 400.
    const said = (error instanceof Anthropic.APIError ? (error.error as { error?: { message?: string } } | undefined)?.error?.message : (error as Error).message) ?? "";
    const detail = said.replace(/\s+/g, " ").trim().slice(0, 160);
    if (/api key|api_key|credential/i.test(detail)) return `${name} rejected the API key: ${detail}`;
    return `${name} API error ${status}${detail ? `: ${detail}` : "."}`;
  }
  if (error instanceof Error && /timed? ?out|abort/i.test(error.message)) return `${name} took too long to answer.`;
  return error instanceof Error && error.message ? error.message : `${name} could not read the page.`;
}
