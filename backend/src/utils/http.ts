import axios, { AxiosError, type AxiosInstance, type AxiosRequestConfig } from "axios";
import { env } from "../config/env";
import { ProviderError, type ProviderErrorKind } from "./errors";
import { logger, scrubUrl } from "./logger";

type Provider = ProviderError["provider"];

export function createHttpClient(baseURL: string, headers: Record<string, string> = {}): AxiosInstance {
  return axios.create({
    baseURL,
    timeout: env.HTTP_TIMEOUT_MS,
    headers: { Accept: "application/json", ...headers },
  });
}

/** Maps an HTTP status + body to a provider error category. */
function classify(status: number | undefined, bodyText: string): ProviderErrorKind {
  if (status === 401 || status === 403) {
    // FMP returns 403 for legacy/restricted endpoints and 401 for bad keys.
    return /legacy|subscription|plan|premium|upgrade/i.test(bodyText) ? "subscription" : "auth";
  }
  if (status === 402) return "subscription";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limit";
  if (status && status >= 500) return "network";
  return "unknown";
}

export function toProviderError(provider: Provider, err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof AxiosError) {
    if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
      return new ProviderError(provider, "timeout", `Request timed out after ${env.HTTP_TIMEOUT_MS}ms`);
    }
    const status = err.response?.status;
    if (!err.response) {
      return new ProviderError(provider, "network", `Network error: ${err.code ?? err.message}`);
    }
    const data = err.response.data;
    const bodyText = typeof data === "string" ? data : JSON.stringify(data ?? "");
    // Keep provider messages short and make sure no key leaks into them.
    const providerMessage = scrubUrl(bodyText).slice(0, 300);
    return new ProviderError(provider, classify(status, bodyText), `HTTP ${status}: ${providerMessage}`, status);
  }
  return new ProviderError(provider, "unknown", err instanceof Error ? err.message : String(err));
}

const RETRYABLE: ProviderErrorKind[] = ["rate_limit", "timeout", "network"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Performs a request with exponential backoff on rate limits, timeouts and 5xx.
 * Non-retryable errors (auth, subscription, 404) fail immediately.
 */
export async function requestWithRetry<T>(
  provider: Provider,
  client: AxiosInstance,
  config: AxiosRequestConfig,
  maxRetries = 2,
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const res = await client.request<T>(config);
      return res.data;
    } catch (err) {
      const providerErr = toProviderError(provider, err);
      if (attempt >= maxRetries || !RETRYABLE.includes(providerErr.kind)) throw providerErr;
      const retryAfter = err instanceof AxiosError ? Number(err.response?.headers?.["retry-after"]) : NaN;
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
      logger.warn({ provider, kind: providerErr.kind, attempt: attempt + 1, delay, url: scrubUrl(config.url ?? "") }, "Retrying provider request");
      await sleep(Math.min(delay, 10_000));
      attempt += 1;
    }
  }
}

