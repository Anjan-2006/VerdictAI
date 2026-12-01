import Groq from "groq-sdk";
import { ChatGroq } from "@langchain/groq";
import { env } from "./env";

/**
 * Central LLM configuration. Every agent obtains its model from here so the
 * provider, per-agent model selection, retries and timeouts are configured in one place.
 *
 * SDK-level retries are disabled (maxRetries: 0) so `src/utils/llm.ts` owns
 * retry-after parsing, jittered exponential backoff, concurrency control and metrics.
 */

export type AgentRoleKey = "research" | "bull" | "bear" | "arbiter";

/** Raw Groq SDK client - used for connectivity checks and JSON-mode calls. */
export const groqClient = new Groq({
  apiKey: env.GROQ_API_KEY,
  maxRetries: 0,
  timeout: env.LLM_TIMEOUT_MS,
});

/** Dedicated Groq SDK client for Report Chat (uses GROQ_API_KEY_1 if configured, else falls back to GROQ_API_KEY). */
export const groqChatClient = env.GROQ_API_KEY_1
  ? new Groq({
      apiKey: env.GROQ_API_KEY_1,
      maxRetries: 0,
      timeout: env.LLM_TIMEOUT_MS,
    })
  : groqClient;

export interface ChatModelOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

const modelCache = new Map<string, ChatGroq>();

/** Returns the configured Groq model for a given agent role. */
export function getModelForAgent(role: AgentRoleKey): string {
  return role === "arbiter" ? env.GROQ_MODEL : env.GROQ_MODEL_FAST;
}

/** Optional explicitly configured fallback model (never silently picks an unconfigured model). */
export const fallbackModelName: string | undefined = env.GROQ_MODEL_FALLBACK;

/** LangChain chat model (cached per model + option set). */
export function getChatModel(options: ChatModelOptions = {}): ChatGroq {
  const modelName = options.model ?? env.GROQ_MODEL;
  const temperature = options.temperature ?? env.LLM_TEMPERATURE;
  const maxTokens = options.maxTokens ?? 3000;
  const key = `${modelName}:${temperature}:${maxTokens}`;
  let model = modelCache.get(key);
  if (!model) {
    model = new ChatGroq({
      apiKey: env.GROQ_API_KEY,
      model: modelName,
      temperature,
      maxTokens,
      maxRetries: 0,
    });
    modelCache.set(key, model);
  }
  return model;
}

export const llmModelName = env.GROQ_MODEL;
export const llmFastModelName = env.GROQ_MODEL_FAST;

/** Minimal round-trip used by the connectivity check script and tests. */
export async function checkGroqConnectivity(model = env.GROQ_MODEL): Promise<{ model: string; reply: string; latencyMs: number }> {
  const started = Date.now();
  const completion = await groqClient.chat.completions.create({
    model,
    messages: [{ role: "user", content: "Reply with the single word: pong" }],
    max_tokens: 128,
    temperature: 0,
  });
  return { model: completion.model, reply: completion.choices[0]?.message?.content?.trim() ?? "", latencyMs: Date.now() - started };
}
