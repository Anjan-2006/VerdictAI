import { describe, expect, it } from "vitest";
import {
  computeDerivedMetrics,
  computeStockPerformance,
  normalizeBalanceSheet,
  normalizeCashFlow,
  normalizeIncomeStatement,
  normalizePricePoints,
  normalizeProfile,
  normalizeQuote,
} from "../src/services/financial.service";

describe("financial.service normalizers and calculations", () => {
  it("normalizes company profile and represents missing fields as null", () => {
    const profile = normalizeProfile({
      symbol: "NVDA",
      companyName: "NVIDIA Corporation",
      exchange: "NASDAQ",
      marketCap: "3200000000000",
      isActivelyTrading: true,
    });

    expect(profile.symbol).toBe("NVDA");
    expect(profile.companyName).toBe("NVIDIA Corporation");
    expect(profile.marketCap).toBe(3_200_000_000_000);
    expect(profile.ceo).toBeNull();
    expect(profile.sector).toBeNull();
    expect(profile.isActivelyTrading).toBe(true);
  });

  it("normalizes stock quote including unix timestamp conversion", () => {
    const quote = normalizeQuote({
      symbol: "NVDA",
      price: 135.5,
      changePercentage: 2.15,
      timestamp: 1700000000,
    });

    expect(quote.price).toBe(135.5);
    expect(quote.changePercent).toBe(2.15);
    expect(quote.timestamp).toBe(new Date(1700000000 * 1000).toISOString());
    expect(quote.open).toBeNull();
  });

  it("sorts historical price points ascending and filters invalid rows", () => {
    const points = normalizePricePoints([
      { date: "2026-01-03", price: 110, volume: 1000 },
      { date: "2026-01-01", close: 100, volume: 900 },
      { date: "2026-01-02", price: null }, // invalid close
    ]);

    expect(points).toEqual([
      { date: "2026-01-01", close: 100, volume: 900 },
      { date: "2026-01-03", close: 110, volume: 1000 },
    ]);
  });

  it("computes derived metrics deterministically from statements", () => {
    const income = [
      normalizeIncomeStatement({
        date: "2025-01-26",
        fiscalYear: "2025",
        revenue: 100_000,
        grossProfit: 75_000,
        operatingIncome: 60_000,
        netIncome: 50_000,
      }),
      normalizeIncomeStatement({
        date: "2024-01-28",
        fiscalYear: "2024",
        revenue: 50_000,
        netIncome: 25_000,
      }),
    ];
    const balance = [
      normalizeBalanceSheet({
        date: "2025-01-26",
        totalCurrentAssets: 40_000,
        totalCurrentLiabilities: 10_000,
        totalDebt: 10_000,
        totalStockholdersEquity: 50_000,
        cashAndCashEquivalents: 30_000,
      }),
    ];
    const cash = [
      normalizeCashFlow({
        date: "2025-01-26",
        operatingCashFlow: 55_000,
        capitalExpenditure: -5_000,
        freeCashFlow: 50_000,
      }),
    ];

    const derived = computeDerivedMetrics(income, balance, cash);
    expect(derived.latestFiscalYear).toBe("2025");
    expect(derived.revenueGrowthYoY).toBe(1); // +100%
    expect(derived.revenueCagr).toBe(1);
    expect(derived.revenueCagrYears).toBe(1);
    expect(derived.grossMargin).toBe(0.75);
    expect(derived.operatingMargin).toBe(0.6);
    expect(derived.netMargin).toBe(0.5);
    expect(derived.freeCashFlowMargin).toBe(0.5);
    expect(derived.debtToEquity).toBe(0.2);
    expect(derived.netDebt).toBe(-20_000);
    expect(derived.currentRatio).toBe(4);
  });

  it("handles missing statements gracefully without throwing or fabricating numbers", () => {
    const derived = computeDerivedMetrics(null, null, null);
    expect(derived.latestFiscalYear).toBeNull();
    expect(derived.revenueGrowthYoY).toBeNull();
    expect(derived.grossMargin).toBeNull();
    expect(derived.debtToEquity).toBeNull();
  });

  it("computes stock performance returns, 52w range, and max drawdown", () => {
    const history = [
      { date: "2025-01-01", close: 100, volume: 1000 },
      { date: "2025-07-01", close: 150, volume: 1000 },
      { date: "2025-10-01", close: 120, volume: 1000 },
      { date: "2026-01-01", close: 150, volume: 1000 },
    ];
    const perf = computeStockPerformance(history);
    expect(perf).not.toBeNull();
    expect(perf?.lastClose).toBe(150);
    expect(perf?.return1Y).toBe(0.5);
    expect(perf?.high52w).toBe(150);
    expect(perf?.low52w).toBe(100);
    expect(perf?.maxDrawdown1Y).toBe(-0.2); // 120 / 150 - 1
    expect(perf?.distanceFrom52wHigh).toBe(0);
  });
});

