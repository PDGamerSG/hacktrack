/**
 * Which AI service reads hackathon pages (auto-fill and rules), and how it is set up.
 * Plain data and settings logic only: no SDKs, so client components can import it.
 */

export const AI_PROVIDERS = ["anthropic", "openai", "google", "azure", "bedrock", "gateway", "compatible"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** What is saved in Settings. Keys never leave the server. */
export interface AiSettings {
  provider: AiProvider;
  apiKey: string;
  /** Amazon Bedrock with IAM keys only: the secret access key (apiKey is then the access key id). */
  secretKey: string;
  /** Empty: the provider's default model. Azure: the deployment name. */
  model: string;
  /** Azure: resource name or endpoint URL. OpenAI-compatible: base URL. */
  endpoint: string;
  /** Amazon Bedrock region. */
  region: string;
}

export interface ProviderInfo {
  label: string;
  keyLabel: string;
  keyPlaceholder: string;
  /** Empty when the user must name the model. */
  defaultModel: string;
  modelLabel: string;
  modelPlaceholder: string;
  endpoint?: { label: string; placeholder: string; required: boolean };
  region?: boolean;
  /** Bedrock can also sign with IAM access keys. */
  secret?: boolean;
  help: string;
  keyUrl: string;
}

export const PROVIDER_INFO: Record<AiProvider, ProviderInfo> = {
  anthropic: {
    label: "Claude (Anthropic)",
    keyLabel: "Claude API key",
    keyPlaceholder: "sk-ant-…",
    defaultModel: "claude-opus-5-5",
    modelLabel: "Model",
    modelPlaceholder: "claude-opus-5-5",
    help: "Can also read pages that block downloads.",
    keyUrl: "https://platform.claude.com/settings/keys",
  },
  openai: {
    label: "ChatGPT (OpenAI)",
    keyLabel: "OpenAI API key",
    keyPlaceholder: "sk-…",
    defaultModel: "gpt-5.4-mini",
    modelLabel: "Model",
    modelPlaceholder: "gpt-5.4-mini",
    help: "From platform.openai.com → API keys.",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  google: {
    label: "Gemini (Google)",
    keyLabel: "Gemini API key",
    keyPlaceholder: "AIza…",
    defaultModel: "gemini-3.5-flash",
    modelLabel: "Model",
    modelPlaceholder: "gemini-3.5-flash",
    help: "From Google AI Studio → Get API key.",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  azure: {
    label: "Azure OpenAI",
    keyLabel: "Azure API key",
    keyPlaceholder: "Key 1 from the resource's Keys and Endpoint page",
    defaultModel: "",
    modelLabel: "Deployment name",
    modelPlaceholder: "e.g. gpt-5-mini",
    endpoint: { label: "Resource name or endpoint URL", placeholder: "my-resource, or https://my-resource.openai.azure.com/openai/v1", required: true },
    help: "Use the name of a deployment you created in Azure AI Foundry.",
    keyUrl: "https://ai.azure.com/",
  },
  bedrock: {
    label: "Amazon Bedrock",
    keyLabel: "Bedrock API key, or access key ID",
    keyPlaceholder: "Bedrock API key (or AKIA… with a secret below)",
    defaultModel: "amazon.nova-pro-v1:0",
    modelLabel: "Model ID",
    modelPlaceholder: "amazon.nova-pro-v1:0",
    region: true,
    secret: true,
    help: "The model must be enabled for your account in that region. Some models need an inference profile ID such as us.amazon.nova-pro-v1:0.",
    keyUrl: "https://console.aws.amazon.com/bedrock/home#/api-keys",
  },
  gateway: {
    label: "Vercel AI Gateway (any model)",
    keyLabel: "AI Gateway API key",
    keyPlaceholder: "vck_…",
    defaultModel: "google/gemini-3.5-flash",
    modelLabel: "Model",
    modelPlaceholder: "provider/model, e.g. openai/gpt-5.4-mini",
    help: "One key for models from OpenAI, Google, Anthropic, xAI, Mistral, DeepSeek, Meta and more.",
    keyUrl: "https://vercel.com/dashboard/ai-gateway",
  },
  compatible: {
    label: "Other (OpenAI-compatible API)",
    keyLabel: "API key",
    keyPlaceholder: "The provider's API key",
    defaultModel: "",
    modelLabel: "Model",
    modelPlaceholder: "e.g. llama-3.3-70b-versatile",
    endpoint: { label: "Base URL", placeholder: "e.g. https://api.groq.com/openai/v1", required: true },
    help: "Groq, OpenRouter, DeepSeek, Mistral, xAI, Together, Fireworks, Perplexity, or any service with an OpenAI-style /chat/completions API.",
    keyUrl: "",
  },
};

export const isProvider = (v: unknown): v is AiProvider => typeof v === "string" && (AI_PROVIDERS as readonly string[]).includes(v);

export interface AiConfig extends AiSettings {
  /** The model actually used: the saved one or the provider's default. */
  modelId: string;
  source: "saved" | "server";
}

type Env = Record<string, string | undefined>;
const clean = (v: string | undefined) => v?.trim() ?? "";

/** Settings from environment variables: AI_PROVIDER picks one; otherwise the first key found. */
function fromEnv(env: Env): AiSettings | null {
  const model = clean(env.AI_MODEL);
  const endpoint = clean(env.AI_ENDPOINT);
  const base = { secretKey: "", model, endpoint, region: "" };
  const keys: Record<AiProvider, () => AiSettings> = {
    anthropic: () => ({ ...base, provider: "anthropic", apiKey: clean(env.ANTHROPIC_API_KEY) }),
    openai: () => ({ ...base, provider: "openai", apiKey: clean(env.OPENAI_API_KEY) }),
    google: () => ({ ...base, provider: "google", apiKey: clean(env.GOOGLE_GENERATIVE_AI_API_KEY) || clean(env.GEMINI_API_KEY) }),
    azure: () => ({ ...base, provider: "azure", apiKey: clean(env.AZURE_API_KEY), endpoint: endpoint || clean(env.AZURE_RESOURCE_NAME) }),
    bedrock: () => {
      const bearer = clean(env.AWS_BEARER_TOKEN_BEDROCK);
      return {
        ...base,
        provider: "bedrock",
        apiKey: bearer || clean(env.AWS_ACCESS_KEY_ID),
        secretKey: bearer ? "" : clean(env.AWS_SECRET_ACCESS_KEY),
        region: clean(env.AWS_REGION) || "us-east-1",
      };
    },
    gateway: () => ({ ...base, provider: "gateway", apiKey: clean(env.AI_GATEWAY_API_KEY) }),
    compatible: () => ({ ...base, provider: "compatible", apiKey: clean(env.AI_API_KEY) }),
  };
  const chosen = clean(env.AI_PROVIDER).toLowerCase();
  if (isProvider(chosen)) {
    const s = keys[chosen]();
    return s.apiKey ? s : null;
  }
  for (const p of ["anthropic", "openai", "google", "gateway"] as const) {
    const s = keys[p]();
    if (s.apiKey) return { ...s, model: "", endpoint: "" };
  }
  return null;
}

/** What is missing before this setup can be used. Empty when it is complete. */
export function missingSetting(s: AiSettings): string {
  const info = PROVIDER_INFO[s.provider];
  if (!s.apiKey) return `Add the ${info.keyLabel}.`;
  if (info.endpoint?.required && !s.endpoint) return `Add the ${info.endpoint.label.toLowerCase()}.`;
  if (!s.model && !info.defaultModel) return `Add the ${info.modelLabel.toLowerCase()}.`;
  if (s.provider === "bedrock" && !s.region) return "Add the AWS region.";
  return "";
}

/** The AI setup in use: saved in Settings first, then environment variables. Null when there is none. */
export function resolveAi(settings: { ai?: AiSettings | null; anthropicApiKey?: string }, env: Env = process.env): AiConfig | null {
  const saved: AiSettings | null =
    settings.ai ?? (settings.anthropicApiKey ? { provider: "anthropic", apiKey: settings.anthropicApiKey, secretKey: "", model: "", endpoint: "", region: "" } : null);
  const pick = saved && !missingSetting(saved) ? { s: saved, source: "saved" as const } : null;
  const env_ = pick ? null : fromEnv(env);
  const chosen = pick ?? (env_ && !missingSetting(env_) ? { s: env_, source: "server" as const } : null);
  if (!chosen) return null;
  return { ...chosen.s, modelId: chosen.s.model || PROVIDER_INFO[chosen.s.provider].defaultModel, source: chosen.source };
}

/** What Settings shows: never the key itself. */
export interface AiStatus {
  configured: boolean;
  source: "saved" | "server" | "none";
  provider: AiProvider;
  label: string;
  model: string;
  endpoint: string;
  region: string;
  keyHint: string;
  iamKeys: boolean;
}

export function describeAi(config: AiConfig | null): AiStatus {
  if (!config)
    return { configured: false, source: "none", provider: "anthropic", label: "", model: "", endpoint: "", region: "", keyHint: "", iamKeys: false };
  return {
    configured: true,
    source: config.source,
    provider: config.provider,
    label: PROVIDER_INFO[config.provider].label,
    model: config.modelId,
    endpoint: config.endpoint,
    region: config.region,
    keyHint: config.source === "saved" ? `…${config.apiKey.slice(-4)}` : "",
    iamKeys: Boolean(config.secretKey),
  };
}

/** A short name for messages: "Claude", "ChatGPT", "Gemini"… */
export const shortName = (p: AiProvider) =>
  ({ anthropic: "Claude", openai: "ChatGPT", google: "Gemini", azure: "Azure OpenAI", bedrock: "Bedrock", gateway: "AI Gateway", compatible: "The AI service" })[p];
