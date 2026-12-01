import { env } from "../config/env";
import { ProviderError } from "../utils/errors";
import { createHttpClient, requestWithRetry } from "../utils/http";
import { logger } from "../utils/logger";
import { isRecord, pickNumber, pickString, truncate } from "../utils/normalize";
import type { SearchCategory, WebResearch, WebSearchQueryLog, WebSearchResult } from "../types/financial.types";

/**
 * Tavily Search integration - https://docs.tavily.com/documentation/api-reference/endpoint/search
 * Only real results returned by Tavily are used; titles/URLs/snippets are passed through unchanged
 * (snippets are truncated for prompt size).
 */

const TAVILY_BASE_URL = "https://api.tavily.com";
const SNIPPET_MAX_CHARS = 600;

const client = createHttpClient(TAVILY_BASE_URL, {
  Authorization: `Bearer ${env.TAVILY_API_KEY}`,
  "Content-Type": "application/json",
});

export interface SearchOptions {
  topic?: "general" | "news" | "finance";
  timeRange?: "day" | "week" | "month" | "year";
  maxResults?: number;
  searchDepth?: "basic" | "advanced";
  includeDomains?: string[];
  excludeDomains?: string[];
}

export type RawSearchResult = Omit<WebSearchResult, "id" | "category" | "query">;

/** Single Tavily search. Throws ProviderError on failure. */
export async function searchWeb(query: string, options: SearchOptions = {}): Promise<RawSearchResult[]> {
  const body = {
    query,
    topic: options.topic ?? "general",
    search_depth: options.searchDepth ?? "basic",
    max_results: options.maxResults ?? 5,
    include_answer: false,
    include_raw_content: false,
    ...(options.timeRange ? { time_range: options.timeRange } : {}),
    ...(options.includeDomains?.length ? { include_domains: options.includeDomains } : {}),
    ...(options.excludeDomains?.length ? { exclude_domains: options.excludeDomains } : {}),
  };

  const data = await requestWithRetry<unknown>("tavily", client, { method: "POST", url: "/search", data: body });
  if (!isRecord(data) || !Array.isArray(data.results)) {
    throw new ProviderError("tavily", "bad_response", "Unexpected Tavily response shape");
  }

  return data.results
    .filter(isRecord)
    .map((r) => ({
      title: pickString(r, "title") ?? "(untitled)",
      url: pickString(r, "url") ?? "",
      snippet: truncate((pickString(r, "content") ?? "").replace(/\s+/g, " "), SNIPPET_MAX_CHARS),
      publishedDate: pickString(r, "published_date", "publishedDate"),
      score: pickNumber(r, "score"),
    }))
    .filter((r) => /^https?:\/\//.test(r.url));
}

interface PlannedQuery {
  category: SearchCategory;
  query: string;
  options: SearchOptions;
}

/** Builds the research query plan for a company. */
export function buildCompanyQueries(symbol: string, companyName: string, question: string, industry?: string | null): PlannedQuery[] {
  const name = companyName || symbol;
  const queries: PlannedQuery[] = [
    { category: "news", query: `${name} (${symbol}) stock latest news`, options: { topic: "news", timeRange: "month", maxResults: 6 } },
    { category: "earnings", query: `${name} ${symbol} quarterly earnings results revenue guidance`, options: { topic: "news", timeRange: "year", maxResults: 5 } },
    {
      category: "industry",
      query: `${industry ? `${industry} industry` : `${name} industry`} trends outlook ${new Date().getFullYear()}`,
      options: { topic: "general", timeRange: "year", maxResults: 4 },
    },
    { category: "competitors", query: `${name} competitors market share competitive landscape`, options: { topic: "general", timeRange: "year", maxResults: 4 } },
  ];
  if (question.trim()) {
    queries.push({ category: "question", query: `${name} ${question}`.slice(0, 380), options: { topic: "general", timeRange: "year", maxResults: 5 } });
  }
  return queries;
}

/**
 * Runs the full query plan in parallel. Individual query failures are logged
 * in `queries` and do not fail the whole research. Results are de-duplicated by URL.
 * Citation ids (S1, S2, ...) are assigned in order of appearance.
 */
export async function gatherCompanyResearch(
  symbol: string,
  companyName: string,
  question: string,
  industry?: string | null,
): Promise<WebResearch> {
  const plan = buildCompanyQueries(symbol, companyName, question, industry);

  const outcomes = await Promise.allSettled(plan.map((q) => searchWeb(q.query, q.options)));

  const seen = new Set<string>();
  const results: WebSearchResult[] = [];
  const queries: WebSearchQueryLog[] = [];

  outcomes.forEach((outcome, idx) => {
    const { category, query } = plan[idx];
    if (outcome.status === "rejected") {
      const error = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      // An invalid Tavily key is a configuration error that should surface clearly.
      if (outcome.reason instanceof ProviderError && outcome.reason.kind === "auth") throw outcome.reason;
      logger.warn({ category, error }, "Tavily query failed");
      queries.push({ category, query, status: "error", resultCount: 0, error });
      return;
    }
    let added = 0;
    for (const r of outcome.value) {
      const key = r.url.replace(/[#?].*$/, "").replace(/\/$/, "");
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ ...r, id: `S${results.length + 1}`, category, query });
      added += 1;
    }
    queries.push({ category, query, status: "ok", resultCount: added });
  });

  return { queries, results, retrievedAt: new Date().toISOString() };
}

