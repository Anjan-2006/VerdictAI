import { z, type ZodType } from "zod";
import Groq from "groq-sdk";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { env } from "../config/env";
import { fallbackModelName, getChatModel, groqClient } from "../config/groq";
import { ProviderError, errorMessage } from "./errors";
import { logger } from "./logger";

/**
 * Structured LLM invocation with rate-limit handling, concurrency control,
 * compact JSON repair (no full-response duplication), and token usage capture.
 *
 * Layered flow:
 *  1. LangChain `withStructuredOutput` (Groq tool calling, includeRaw: true) -> Zod validation.
 *  2. If tool calling fails (schema mismatch, tool_use_failed, etc.), fall back to
 *     Groq SDK JSON mode with the JSON Schema embedded in the system prompt.
 *  3. If JSON fails Zod validation, perform a compact repair retry using ONLY the
 *     concise Zod error list (never echoing the entire failed JSON response back).
 *
 * All provider calls run inside a concurrency semaphore (`GROQ_MAX_CONCURRENCY`)
 * and honor `retry-after` / Groq body retry hints with jittered exponential backoff.
 */

export class LlmOutputError extends Error {
  constructor(
    message: string,
    public readonly attempts: string[],
    public readonly meta?: {
      model: string;
      retryCount: number;
      durationMs: number;
      tokenUsage: TokenUsage | null;
    },
  ) {
    super(message);
    this.name = "LlmOutputError";
  }
}

export interface TokenUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
}

export interface StructuredCallParams<T> {
  /** Name used for the tool/function definition, e.g. "research_findings". */
  name: string;
  schema: ZodType<T>;
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface StructuredCallResult<T> {
  data: T;
  model: string;
  method: "tool_calling" | "json_mode" | "json_mode_repair";
  durationMs: number;
  retryCount: number;
  tokenUsage: TokenUsage | null;
}

// ---------------------------------------------------------------------------
// Concurrency semaphore (configurable via GROQ_MAX_CONCURRENCY)
// ---------------------------------------------------------------------------
let activeCalls = 0;
const waitQueue: Array<() => void> = [];

async function withLlmConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  const limit = env.GROQ_MAX_CONCURRENCY;
  if (activeCalls >= limit) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeCalls += 1;
  try {
    return await fn();
  } finally {
    activeCalls -= 1;
    waitQueue.shift()?.();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Error classification & retry-delay extraction (exported for unit tests)
// ---------------------------------------------------------------------------
export type GroqErrorType = "auth" | "rate_limit" | "request_too_large" | "model_not_found" | "server" | "timeout" | "other";

export function classifyGroqError(err: unknown): GroqErrorType {
  if (err instanceof Groq.AuthenticationError || err instanceof Groq.PermissionDeniedError) return "auth";
  const status = (err as { status?: number } | null)?.status;
  const msg = errorMessage(err).toLowerCase();

  if (status === 401 || status === 403) return "auth";
  if (status === 413 || msg.includes("request too large") || msg.includes("reduce your message size")) return "request_too_large";
  if (status === 429 || err instanceof Groq.RateLimitError || msg.includes("rate limit")) return "rate_limit";
  if (status === 404 || msg.includes("model_not_found") || msg.includes("does not exist")) return "model_not_found";
  if ((status && status >= 500) || msg.includes("internal server error") || msg.includes("service unavailable")) return "server";
  if (msg.includes("timeout") || msg.includes("timed out") || msg.includes("aborted")) return "timeout";
  return "other";
}

/**
 * Extracts retry delay in milliseconds from HTTP `retry-after` header or
 * Groq's error message (e.g. "Please try again in 14.32s" or "in 850ms").
 */
export function parseRetryDelayMs(err: unknown): number | null {
  const headers = (err as { headers?: Record<string, string> | { get?: (k: string) => string | null } } | null)?.headers;
  let retryAfterRaw: string | null | undefined;
  if (headers && typeof (headers as { get?: unknown }).get === "function") {
    retryAfterRaw = (headers as { get: (k: string) => string | null }).get("retry-after");
  } else if (headers && typeof headers === "object") {
    retryAfterRaw = (headers as Record<string, string>)["retry-after"] ?? (headers as Record<string, string>)["Retry-After"];
  }
  if (retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs > 0) return Math.ceil(secs * 1000);
  }

  const msg = errorMessage(err);
  const msMatch = msg.match(/try again in\s+(\d+(?:\.\d+)?)\s*ms/i);
  if (msMatch) return Math.ceil(Number(msMatch[1]));

  const minSecMatch = msg.match(/try again in\s+(\d+)m(\d+(?:\.\d+)?)s/i);
  if (minSecMatch) return Math.ceil((Number(minSecMatch[1]) * 60 + Number(minSecMatch[2])) * 1000);

  const secMatch = msg.match(/try again in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) return Math.ceil(Number(secMatch[1]) * 1000);

  return null;
}

export function computeBackoffMs(attempt: number, providerDelayMs: number | null, baseDelayMs = env.GROQ_RETRY_BASE_DELAY_MS): number {
  const exp = baseDelayMs * 2 ** attempt;
  const floor = providerDelayMs != null ? Math.max(providerDelayMs + 500, exp) : exp;
  const jitter = Math.floor(Math.random() * Math.min(1000, baseDelayMs * 0.4));
  return Math.min(floor + jitter, 65_000);
}

// ---------------------------------------------------------------------------
// Token usage helpers (never fabricate numbers when provider omits them)
// ---------------------------------------------------------------------------
function mergeUsage(acc: TokenUsage | null, next: TokenUsage | null): TokenUsage | null {
  if (!next) return acc;
  if (!acc) return { ...next };
  const sum = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
  return {
    promptTokens: sum(acc.promptTokens, next.promptTokens),
    completionTokens: sum(acc.completionTokens, next.completionTokens),
    reasoningTokens: sum(acc.reasoningTokens, next.reasoningTokens),
    totalTokens: sum(acc.totalTokens, next.totalTokens),
  };
}

function extractGroqUsage(usage: Groq.Completions.CompletionUsage | undefined): TokenUsage | null {
  if (!usage) return null;
  const details = (usage as unknown as { completion_tokens_details?: { reasoning_tokens?: number } }).completion_tokens_details;
  return {
    promptTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : null,
    completionTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : null,
    reasoningTokens: typeof details?.reasoning_tokens === "number" ? details.reasoning_tokens : null,
    totalTokens: typeof usage.total_tokens === "number" ? usage.total_tokens : null,
  };
}

function extractLangChainUsage(rawMessage: unknown): TokenUsage | null {
  if (!rawMessage || typeof rawMessage !== "object") return null;
  const msg = rawMessage as {
    usage_metadata?: { input_tokens?: number; output_tokens?: number; total_tokens?: number; output_token_details?: { reasoning?: number } };
    response_metadata?: { tokenUsage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number }; usage?: Groq.Completions.CompletionUsage };
  };
  if (msg.response_metadata?.usage) return extractGroqUsage(msg.response_metadata.usage);
  const um = msg.usage_metadata;
  const tu = msg.response_metadata?.tokenUsage;
  if (!um && !tu) return null;
  return {
    promptTokens: um?.input_tokens ?? tu?.promptTokens ?? null,
    completionTokens: um?.output_tokens ?? tu?.completionTokens ?? null,
    reasoningTokens: um?.output_token_details?.reasoning ?? null,
    totalTokens: um?.total_tokens ?? tu?.totalTokens ?? null,
  };
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 12)
    .map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}

/** Extracts a JSON object from model text (handles ```json fences and leading prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("No JSON object found in model output");
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Compacts an oversized user prompt after an HTTP 413 so a retry can fit within
 * Groq's TPM single-request limit without losing the top facts or source catalog.
 */
export function compactPromptFor413(userPrompt: string, maxChars = 7000): string {
  if (userPrompt.length <= maxChars) return userPrompt;
  const catalogIdx = userPrompt.indexOf("SOURCE CATALOG");
  if (catalogIdx > 0) {
    const catalog = userPrompt.slice(catalogIdx);
    const headBudget = Math.max(2000, maxChars - catalog.length - 80);
    return `${userPrompt.slice(0, headBudget)}\n...[truncated to fit provider token limit]...\n\n${catalog}`;
  }
  return `${userPrompt.slice(0, maxChars - 50)}\n...[truncated to fit provider token limit]...`;
}

/**
 * Executes a single provider call with retry-after honoring, jittered exponential backoff,
 * and optional explicit fallback model switching on 404 model_not_found.
 */
async function executeWithRetry<R>(
  ctx: { agent: string; model: string; maxRetries: number; onRetry: () => void; onModelSwitch: (m: string) => void },
  fn: (activeModel: string) => Promise<R>,
): Promise<R> {
  let activeModel = ctx.model;
  let attempt = 0;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const callStarted = Date.now();
    try {
      return await withLlmConcurrency(() => fn(activeModel));
    } catch (err) {
      const errorType = classifyGroqError(err);
      if (errorType === "auth") {
        throw new ProviderError("groq", "auth", "Groq rejected the API key (check GROQ_API_KEY)");
      }

      // Explicit fallback model switch ONLY when configured via GROQ_MODEL_FALLBACK
      if (errorType === "model_not_found" && fallbackModelName && activeModel !== fallbackModelName) {
        logger.warn(
          { agent: ctx.agent, fromModel: activeModel, toModel: fallbackModelName, errorType },
          "Configured Groq model unavailable; switching to GROQ_MODEL_FALLBACK",
        );
        activeModel = fallbackModelName;
        ctx.onModelSwitch(activeModel);
        ctx.onRetry();
        continue;
      }

      const providerDelay = parseRetryDelayMs(err);
      const isDailyQuotaExhausted =
        errorType === "rate_limit" &&
        ((providerDelay != null && providerDelay > 65_000) || /tokens per day|TPD/i.test(errorMessage(err)));

      // If daily quota (TPD) is exhausted on this model, immediately switch to GROQ_MODEL_FALLBACK if available,
      // otherwise fail fast instead of sleeping 65s repeatedly for a multi-minute/hour daily reset.
      if (isDailyQuotaExhausted) {
        if (fallbackModelName && activeModel !== fallbackModelName) {
          logger.warn(
            { agent: ctx.agent, fromModel: activeModel, toModel: fallbackModelName, reason: errorMessage(err).slice(0, 220) },
            "Groq daily token limit reached; switching to GROQ_MODEL_FALLBACK",
          );
          activeModel = fallbackModelName;
          ctx.onModelSwitch(activeModel);
          ctx.onRetry();
          attempt = 0;
          continue;
        }
        logger.warn(
          { agent: ctx.agent, model: activeModel, errorType, reason: errorMessage(err).slice(0, 220) },
          "Groq daily token limit (TPD) exhausted; failing fast",
        );
        throw err;
      }

      const retryable = errorType === "rate_limit" || errorType === "server" || errorType === "timeout";
      if (!retryable || attempt >= ctx.maxRetries) {
        logger.warn(
          { agent: ctx.agent, model: activeModel, errorType, retryCount: attempt, durationMs: Date.now() - callStarted, reason: errorMessage(err).slice(0, 220) },
          "Groq request failed (no further retries)",
        );
        throw err;
      }

      const delayMs = computeBackoffMs(attempt, providerDelay);
      attempt += 1;
      ctx.onRetry();
      logger.warn(
        { agent: ctx.agent, model: activeModel, errorType, retryCount: attempt, delayMs, durationMs: Date.now() - callStarted, reason: errorMessage(err).slice(0, 220) },
        "Groq transient/rate-limit error; waiting before retry",
      );
      await sleep(delayMs);
    }
  }
}

export async function invokeStructured<T>(params: StructuredCallParams<T>): Promise<StructuredCallResult<T>> {
  const started = Date.now();
  let activeModel = params.model ?? env.GROQ_MODEL;
  const temperature = params.temperature ?? env.LLM_TEMPERATURE;
  const maxTokens = params.maxTokens ?? 2600;
  const attempts: string[] = [];
  let retryCount = 0;
  let totalUsage: TokenUsage | null = null;
  let userPrompt = params.userPrompt;

  const retryCtx = {
    agent: params.name,
    model: activeModel,
    maxRetries: env.GROQ_MAX_RETRIES,
    onRetry: () => {
      retryCount += 1;
    },
    onModelSwitch: (m: string) => {
      activeModel = m;
    },
  };

  // ---- Attempt 1: LangChain tool calling (with includeRaw to capture token usage) ------
  try {
    const rawResult = await executeWithRetry(retryCtx, async (model) => {
      const structured = getChatModel({ model, temperature, maxTokens }).withStructuredOutput(params.schema, {
        name: params.name,
        includeRaw: true,
      });
      return structured.invoke([new SystemMessage(params.systemPrompt), new HumanMessage(userPrompt)], {
        timeout: env.LLM_TIMEOUT_MS,
      });
    });

    totalUsage = mergeUsage(totalUsage, extractLangChainUsage(rawResult?.raw));
    const parsed = params.schema.safeParse(rawResult?.parsed);
    if (parsed.success) {
      return {
        data: parsed.data,
        model: activeModel,
        method: "tool_calling",
        durationMs: Date.now() - started,
        retryCount,
        tokenUsage: totalUsage,
      };
    }
    attempts.push(`tool_calling: schema validation failed\n${formatZodIssues(parsed.error)}`);
  } catch (err) {
    if (err instanceof ProviderError && err.kind === "auth") throw err;
    const errorType = classifyGroqError(err);
    attempts.push(`tool_calling (${errorType}): ${errorMessage(err).slice(0, 350)}`);
    if (errorType === "rate_limit") {
      // Retries & fallback were already exhausted inside executeWithRetry; do not hang another 4+ minutes in json_mode.
      throw new LlmOutputError(
        `LLM (${activeModel}) rate-limited on "${params.name}": ${errorMessage(err).slice(0, 250)}`,
        attempts,
        { model: activeModel, retryCount, durationMs: Date.now() - started, tokenUsage: totalUsage },
      );
    }
    if (errorType === "request_too_large") {
      userPrompt = compactPromptFor413(userPrompt);
    }
  }

  logger.warn(
    { agent: params.name, model: activeModel, reason: attempts[attempts.length - 1]?.slice(0, 200) },
    "Structured output via tool calling failed - using JSON mode fallback",
  );

  // ---- Attempt 2 & 3: JSON mode with explicit schema + COMPACT repair (no full echo) ---
  const jsonSchema = JSON.stringify(z.toJSONSchema(params.schema, { unrepresentable: "any" }));
  const baseSystem =
    `${params.systemPrompt}\n\n` +
    `OUTPUT FORMAT: Respond with a single JSON object (no markdown, no prose) matching this JSON Schema:\n${jsonSchema}`;

  let lastValidationIssues: string | null = null;

  for (const method of ["json_mode", "json_mode_repair"] as const) {
    // Compact repair: never append the entire failed JSON response; only append concise Zod error bullets.
    const repairAddon =
      method === "json_mode_repair" && lastValidationIssues
        ? `\n\nIMPORTANT — A prior attempt failed schema validation with these errors:\n${lastValidationIssues}\nReturn a fresh, complete, valid JSON object fixing every error above.`
        : "";

    const messages: Groq.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: baseSystem },
      { role: "user", content: `${userPrompt}${repairAddon}` },
    ];

    try {
      const completion = await executeWithRetry(retryCtx, (model) =>
        groqClient.chat.completions.create({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
        }),
      );

      totalUsage = mergeUsage(totalUsage, extractGroqUsage(completion.usage));
      const text = completion.choices[0]?.message?.content ?? "";
      const parsed = params.schema.safeParse(extractJson(text));
      if (parsed.success) {
        return {
          data: parsed.data,
          model: activeModel,
          method,
          durationMs: Date.now() - started,
          retryCount,
          tokenUsage: totalUsage,
        };
      }
      lastValidationIssues = formatZodIssues(parsed.error);
      attempts.push(`${method}: schema validation failed\n${lastValidationIssues}`);
    } catch (err) {
      if (err instanceof ProviderError && err.kind === "auth") throw err;
      const errorType = classifyGroqError(err);
      attempts.push(`${method} (${errorType}): ${errorMessage(err).slice(0, 350)}`);
      if (errorType === "request_too_large") {
        // Shrink prompt further before attempting the compact repair round.
        userPrompt = compactPromptFor413(userPrompt, 5000);
        continue;
      }
      if (errorType === "model_not_found" || errorType === "rate_limit") break;
    }
  }

  throw new LlmOutputError(
    `LLM (${activeModel}) failed to produce valid "${params.name}" output after ${attempts.length} attempts`,
    attempts,
    { model: activeModel, retryCount, durationMs: Date.now() - started, tokenUsage: totalUsage },
  );
}
