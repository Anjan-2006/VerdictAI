import { describe, expect, it } from "vitest";
import { getModelForAgent } from "../src/config/groq";
import { fmpProvider } from "../src/services/providers/fmp.provider";
import type { ResearchContext } from "../src/types/financial.types";
import { auditCitations } from "../src/utils/citations";
import { classifyGroqError, compactPromptFor413, computeBackoffMs, parseRetryDelayMs } from "../src/utils/llm";
import { buildCompactFactSheet, buildDataGapsNote, buildFactSheet, buildNewsDigest, buildSourceCatalog } from "../src/utils/promptContext";

function sampleContext(): ResearchContext {
  const now = new Date().toISOString();
  const meta = { provider: "yfinance" as const, endpoint: "http://127.0.0.1:8001/api/v1/profile/INFY.NS", retrievedAt: now };
  return {
    symbol: "INFY.NS",
    researchQuestion: "Is Infosys financially strong?",
    companyProfile: {
      status: "available",
      data: {
        symbol: "INFY.NS",
        companyName: "Infosys Limited",
        exchange: "NSI",
        currency: "INR",
        sector: "Technology",
        industry: "Information Technology Services",
        country: "India",
        ceo: "Salil Parekh",
        website: "https://infosys.com",
        description: "A".repeat(600),
        fullTimeEmployees: 300000,
        ipoDate: null,
        marketCap: 6_000_000_000_000,
        beta: 0.8,
        image: null,
        isEtf: false,
        isActivelyTrading: true,
      },
      source: meta,
    },
    financialData: {
      incomeStatements: {
        status: "available",
        data: Array.from({ length: 5 }, (_, i) => ({
          date: `${2025 - i}-03-31`,
          fiscalYear: `${2025 - i}`,
          period: "FY",
          frequency: "annual",
          currency: "USD",
          units: "absolute",
          revenue: 19_000_000_000 - i * 1_000_000_000,
          costOfRevenue: null,
          grossProfit: 6_000_000_000,
          researchAndDevelopment: null,
          operatingExpenses: null,
          operatingIncome: 4_000_000_000,
          ebitda: null,
          interestExpense: null,
          netIncome: 3_100_000_000,
          eps: null,
          epsDiluted: 0.75,
        })),
        source: meta,
      },
      balanceSheets: { status: "unavailable", data: null, reason: "test", source: meta },
      cashFlowStatements: { status: "unavailable", data: null, reason: "test", source: meta },
      quarterlyCashFlowStatements: { status: "unavailable", data: null, reason: "Not published", source: meta },
      keyMetrics: { status: "unavailable", data: null, reason: "test", source: meta },
      ratios: { status: "unavailable", data: null, reason: "test", source: meta },
      derived: {
        latestFiscalYear: "2025",
        revenueGrowthYoY: 0.055,
        revenueCagr: 0.06,
        revenueCagrYears: 4,
        netIncomeGrowthYoY: 0.05,
        grossMargin: 0.31,
        operatingMargin: 0.21,
        netMargin: 0.16,
        freeCashFlowMargin: null,
        debtToEquity: null,
        netDebt: null,
        currentRatio: null,
      },
    },
    stockData: {
      quote: { status: "unavailable", data: null, reason: "test", source: meta },
      history: { status: "unavailable", data: null, reason: "test", source: meta },
      performance: null,
    },
    webResearch: {
      queries: [],
      results: Array.from({ length: 18 }, (_, i) => ({
        id: `S${i + 1}`,
        title: `News article ${i + 1}`,
        url: `https://example.com/${i + 1}`,
        snippet: "B".repeat(500),
        publishedDate: "2026-11-15",
        score: (18 - i) / 20,
        category: "news",
        query: "INFY",
      })),
      retrievedAt: now,
    },
    sources: [
      { id: "F1", type: "financial_data", title: "Company profile - INFY.NS", url: meta.endpoint, provider: "yfinance", publishedDate: null, retrievedAt: now },
      { id: "S1", type: "web", title: "News article 1", url: "https://example.com/1", provider: "Tavily", publishedDate: "2026-11-15", retrievedAt: now },
    ],
    dataAvailability: { companyProfile: "available", quarterlyCashFlowStatements: "unavailable" },
    warnings: ["quarterlyCashFlowStatements: UNAVAILABLE - Not published"],
  };
}

describe("optimization: prompts, rate limits, models, citations, FMP plan", () => {
  it("reduces prompt context size and flags price vs statement currency mismatch", () => {
    const ctx = sampleContext();
    const full = buildFactSheet(ctx);
    const compact = buildCompactFactSheet(ctx);
    expect(compact.length).toBeLessThan(full.length);
    // Only 3 annual periods included in full fact sheet (not 5)
    expect(JSON.parse(full).annualIncome3Y).toHaveLength(3);
    // Explicit currency mismatch note preserved (INR price vs USD statements)
    expect(full).toContain("Do NOT silently convert or mix currencies");
    expect(buildDataGapsNote(ctx)).toContain("Stock trades in INR while financial statements are reported in USD");

    const digest = buildNewsDigest(ctx.webResearch.results, 220, 10);
    expect(digest.split("\n")).toHaveLength(10);
    expect(digest.length).toBeLessThan(3500);

    const catalog = buildSourceCatalog(ctx.sources);
    expect(catalog).toContain("VALID SOURCE IDs (use ONLY these exact IDs): F1, S1");
    expect(catalog).toContain("FINANCIAL DATA SOURCES:");
    expect(catalog).toContain("WEB RESEARCH SOURCES:");
  });

  it("assigns fast model to Research/Bull/Bear and strong model to Arbiter", () => {
    expect(getModelForAgent("research")).toBe(process.env.GROQ_MODEL_FAST);
    expect(getModelForAgent("bull")).toBe(process.env.GROQ_MODEL_FAST);
    expect(getModelForAgent("bear")).toBe(process.env.GROQ_MODEL_FAST);
    expect(getModelForAgent("arbiter")).toBe(process.env.GROQ_MODEL);
  });

  it("classifies 429/413/404/5xx errors and parses Groq retry-after hints", () => {
    expect(classifyGroqError({ status: 429, message: "Rate limit reached" })).toBe("rate_limit");
    expect(classifyGroqError({ status: 413, message: "Request too large" })).toBe("request_too_large");
    expect(classifyGroqError({ status: 404, message: "model_not_found" })).toBe("model_not_found");
    expect(classifyGroqError({ status: 503, message: "Service unavailable" })).toBe("server");

    expect(parseRetryDelayMs({ headers: { "retry-after": "12" } })).toBe(12_000);
    expect(parseRetryDelayMs(new Error("Please try again in 14.32s"))).toBe(14_320);
    expect(parseRetryDelayMs(new Error("Please try again in 850ms"))).toBe(850);
    expect(parseRetryDelayMs(new Error("Please try again in 1m5.5s"))).toBe(65_500);

    const backoff = computeBackoffMs(0, 10_000, 2000);
    expect(backoff).toBeGreaterThanOrEqual(10_500);
    expect(backoff).toBeLessThanOrEqual(65_000);
  });

  it("compacts oversized prompts on 413 while preserving the SOURCE CATALOG", () => {
    const big = `HEADER\n${"X".repeat(9000)}\n\nSOURCE CATALOG:\n[F1] Profile\n[S1] News`;
    const compacted = compactPromptFor413(big, 4000);
    expect(compacted.length).toBeLessThanOrEqual(4100);
    expect(compacted).toContain("SOURCE CATALOG:");
    expect(compacted).toContain("[F1] Profile");
  });

  it("audits uncited claims transparently", () => {
    const audit = auditCitations({
      research: {
        importantMetrics: [
          { name: "Rev", sourceIds: ["F1"] },
          { name: "Margin", sourceIds: [] },
        ],
      },
    });
    expect(audit.totalClaimSlots).toBe(2);
    expect(audit.citedClaimSlots).toBe(1);
    expect(audit.uncitedClaimSlots).toBe(1);
    expect(audit.uncitedPaths).toEqual(["research.importantMetrics[1]"]);
  });

  it("skips FMP quarterly statements on FMP_PLAN=free without burning quota", async () => {
    const res = await fmpProvider.getIncomeStatements("NVDA", "quarterly", 8);
    expect(res.status).toBe("subscription_restricted");
    expect(res.data).toBeNull();
    expect(res.reason).toContain("FMP_PLAN=free");
  });
});

