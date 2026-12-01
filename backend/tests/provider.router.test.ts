import { describe, expect, it, vi } from "vitest";
import { MARKET_ROUTING, getProviderChain, routeDataset } from "../src/services/providers/provider.router";
import { resolveSymbol, type FinancialDataProvider } from "../src/services/providers/types";
import type { DataResult } from "../src/types/financial.types";

function fakeProvider(id: "yfinance" | "fmp" | "eodhd", result: DataResult<string>): FinancialDataProvider {
  return {
    id,
    displayName: id === "fmp" ? "Financial Modeling Prep" : id === "eodhd" ? "EODHD" : "yfinance",
    isConfigured: () => true,
    supportsMarket: () => true,
    getCompanyProfile: vi.fn(),
    getStockQuote: vi.fn(),
    getHistoricalPrices: vi.fn(),
    getIncomeStatements: vi.fn(),
    getBalanceSheets: vi.fn(),
    getCashFlowStatements: vi.fn(),
    getKeyMetrics: vi.fn(),
    getFinancialRatios: vi.fn(),
    getCorporateActions: vi.fn(),
    // Helper accessed via fetchFn in tests
    ...({ _res: result } as Record<string, unknown>),
  };
}

describe("symbol resolution & multi-provider routing", () => {
  it("resolves Indian, US, Japanese, and US share-class symbols correctly", () => {
    expect(resolveSymbol("RELIANCE.NS")).toMatchObject({
      market: "IN",
      exchange: "NSE",
      yfinanceSymbol: "RELIANCE.NS",
      eodhdSymbol: "RELIANCE.NSE",
    });

    expect(resolveSymbol("NVDA")).toMatchObject({
      market: "US",
      exchange: "US",
      yfinanceSymbol: "NVDA",
      fmpSymbol: "NVDA",
      eodhdSymbol: "NVDA.US",
    });

    expect(resolveSymbol("7203.T")).toMatchObject({
      market: "OTHER",
      exchange: "TSE",
      yfinanceSymbol: "7203.T",
      eodhdSymbol: "7203.TSE",
    });

    expect(resolveSymbol("BRK.B")).toMatchObject({
      market: "US",
      exchange: "US",
      yfinanceSymbol: "BRK-B",
      fmpSymbol: "BRK-B",
      eodhdSymbol: "BRK-B.US",
    });
  });

  it("selects the configured primary and fallback providers per market", () => {
    expect(MARKET_ROUTING).toEqual({
      IN: ["yfinance", "eodhd"],
      US: ["fmp", "yfinance"],
      OTHER: ["yfinance", "eodhd"],
    });

    expect(getProviderChain("RELIANCE.NS").map((p) => p.id)).toEqual(["yfinance", "eodhd"]);
    expect(getProviderChain("AAPL").map((p) => p.id)).toEqual(["fmp", "yfinance"]);
    expect(getProviderChain("7203.T").map((p) => p.id)).toEqual(["yfinance", "eodhd"]);
  });

  it("uses primary when available and does not call fallback", async () => {
    const now = new Date().toISOString();
    const p1 = fakeProvider("fmp", {
      status: "available",
      data: "primary-data",
      source: { provider: "Financial Modeling Prep", endpoint: "/profile", retrievedAt: now },
    });
    const p2 = fakeProvider("yfinance", {
      status: "available",
      data: "fallback-data",
      source: { provider: "yfinance", endpoint: "/profile", retrievedAt: now },
    });

    const spy = vi.fn(async (p: FinancialDataProvider) => (p as unknown as { _res: DataResult<string> })._res);
    const res = await routeDataset("NVDA", "profile", spy, [p1, p2]);

    expect(res.status).toBe("available");
    expect(res.data).toBe("primary-data");
    expect(res.source.provider).toBe("Financial Modeling Prep");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("falls back when primary is subscription_restricted or missing_credentials", async () => {
    const now = new Date().toISOString();
    const p1 = fakeProvider("fmp", {
      status: "subscription_restricted",
      data: null,
      reason: "Paid plan required",
      source: { provider: "Financial Modeling Prep", endpoint: "/profile", retrievedAt: now },
    });
    const p2 = fakeProvider("yfinance", {
      status: "available",
      data: "fallback-data",
      source: { provider: "yfinance", endpoint: "/profile", retrievedAt: now },
    });

    const spy = vi.fn(async (p: FinancialDataProvider) => (p as unknown as { _res: DataResult<string> })._res);
    const res = await routeDataset("NVDA", "profile", spy, [p1, p2]);

    expect(res.status).toBe("available");
    expect(res.data).toBe("fallback-data");
    expect(res.source.provider).toBe("yfinance");
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

