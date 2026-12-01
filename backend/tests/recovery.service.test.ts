import { describe, expect, it } from "vitest";
import {
  detectMissingFinancialMetrics,
  extractCandidatesFromText,
  verifyRecoveredCandidates,
  type RecoveryCandidate,
} from "../src/services/recovery/recovery.service";
import {
  classifyFrequencyAndCumulative,
  classifySourceTier,
  detectConsolidationBasis,
  detectUnitAndCurrency,
  normalizeUnitToAbsolute,
  parseAccountingNumber,
} from "../src/services/recovery/unitParser";
import type { CashFlowStatement, FinancialData } from "../src/types/financial.types";

const meta = { provider: "yfinance" as const, endpoint: "/test", retrievedAt: new Date().toISOString() };

function makeCashFlow(overrides: Partial<CashFlowStatement> = {}): CashFlowStatement {
  return {
    date: "2026-03-31",
    fiscalYear: "2026",
    period: "FY",
    frequency: "annual",
    currency: "INR",
    units: "absolute",
    operatingCashFlow: 100_000,
    investingCashFlow: -50_000,
    financingCashFlow: -20_000,
    capitalExpenditure: -40_000,
    freeCashFlow: 60_000,
    dividendsPaid: -10_000,
    stockRepurchased: null,
    stockBasedCompensation: null,
    ...overrides,
  };
}

function makeFinancialData(overrides: Partial<FinancialData> = {}): FinancialData {
  return {
    incomeStatements: { status: "available", data: [], source: meta },
    balanceSheets: { status: "available", data: [], source: meta },
    cashFlowStatements: { status: "available", data: [makeCashFlow()], source: meta },
    quarterlyCashFlowStatements: { status: "available", data: [makeCashFlow({ period: "Q2", frequency: "quarterly" })], source: meta },
    keyMetrics: { status: "unavailable", data: null, source: meta },
    ratios: { status: "unavailable", data: null, source: meta },
    derived: {
      latestFiscalYear: "2026",
      revenueGrowthYoY: null,
      revenueCagr: null,
      revenueCagrYears: null,
      netIncomeGrowthYoY: null,
      grossMargin: null,
      operatingMargin: null,
      netMargin: null,
      freeCashFlowMargin: null,
      debtToEquity: null,
      netDebt: null,
      currentRatio: null,
    },
    ...overrides,
  };
}

describe("Financial Data Recovery Layer", () => {
  it("detects missing metrics ONLY when datasets/fields are genuinely unavailable", () => {
    // Complete annual + quarterly cash flow -> should NOT trigger recovery
    expect(detectMissingFinancialMetrics(makeFinancialData())).toEqual([]);

    // Unavailable quarterly cash flow -> triggers ONLY for quarterly
    const missingQtr = detectMissingFinancialMetrics(
      makeFinancialData({
        quarterlyCashFlowStatements: { status: "unavailable", data: null, reason: "Not published", source: meta },
      }),
    );
    expect(missingQtr).toHaveLength(1);
    expect(missingQtr[0].dataset).toBe("quarterlyCashFlowStatements");
    expect(missingQtr[0].metrics).toContain("operatingCashFlow");
    expect(missingQtr[0].metrics).toContain("freeCashFlow");

    // Partial missing fields in annual -> triggers ONLY for those fields
    const partial = detectMissingFinancialMetrics(
      makeFinancialData({
        cashFlowStatements: {
          status: "available",
          data: [makeCashFlow({ investingCashFlow: null, financingCashFlow: null })],
          source: meta,
        },
      }),
    );
    expect(partial).toHaveLength(1);
    expect(partial[0].metrics).toEqual(["investingCashFlow", "financingCashFlow"]);
  });

  it("converts monetary units accurately and parses accounting negatives", () => {
    expect(normalizeUnitToAbsolute(84123, "crore")).toBe(841_230_000_000);
    expect(normalizeUnitToAbsolute(250, "lakh")).toBe(25_000_000);
    expect(normalizeUnitToAbsolute(12.5, "billion")).toBe(12_500_000_000);
    expect(parseAccountingNumber("(1,23,456)")).toBe(-123456);
    expect(parseAccountingNumber("₹ 84,123.5")).toBe(84123.5);
    expect(parseAccountingNumber("—")).toBeNull();

    expect(detectUnitAndCurrency("Consolidated Statement of Cash Flows (₹ in crore)")).toEqual({
      currency: "INR",
      unit: "crore",
    });
    expect(detectUnitAndCurrency("Unaudited Consolidated Financial Results (in USD millions)")).toEqual({
      currency: "USD",
      unit: "million",
    });
  });

  it("validates half-year cumulative vs quarterly periods and rejects standalone mixing", () => {
    const halfYear = classifyFrequencyAndCumulative("Consolidated Cash Flow Statement for the six months ended September 30, 2025 (H1 FY26)");
    expect(halfYear.frequency).toBe("half_year");
    expect(halfYear.isCumulative).toBe(true);
    expect(halfYear.periodLabel).toContain("H1 FY26");

    const quarterly = classifyFrequencyAndCumulative("Cash flows for the three months ended June 30, 2025 (Q1 FY26)");
    expect(quarterly.frequency).toBe("quarterly");
    expect(quarterly.isCumulative).toBe(false);

    expect(detectConsolidationBasis("Consolidated Statement of Cash Flows")).toBe("consolidated");
    expect(detectConsolidationBasis("Standalone Statement of Cash Flows")).toBe("standalone");

    // Reject standalone statement during extraction
    const standaloneRes = extractCandidatesFromText(
      "Standalone Statement of Cash Flows (₹ in crore) for six months ended September 30, 2025\nNet cash flow from operating activities   50,000",
      {
        symbol: "RELIANCE.NS",
        companyName: "Reliance Industries Limited",
        companyWebsite: "https://www.ril.com",
        expectedCurrency: "INR",
        sourceUrl: "https://www.ril.com/standalone.pdf",
        sourceTitle: "Reliance Industries Standalone Results",
        targetMetrics: new Set(["operatingCashFlow"]),
      },
    );
    expect(standaloneRes.candidates).toHaveLength(0);
    expect(standaloneRes.rejected[0].reason).toContain("standalone");
  });

  it("extracts official filing cash flow lines, prevents duplicates, and verifies sources", () => {
    const sampleFiling = `
      Reliance Industries Limited
      Consolidated Statement of Cash Flows for the Half Year ended September 30, 2025 (H1 FY26)
      (₹ in crore)
      Net cash flow from operating activities (A)    84,123    75,200
      Net cash flow used in investing activities (B) (62,400)  (58,100)
      Net cash flow from/(used in) financing activities (C) (15,300) (12,000)
      Expenditure for property, plant and equipment  (55,000)  (50,000)
    `;

    const extracted = extractCandidatesFromText(sampleFiling, {
      symbol: "RELIANCE.NS",
      companyName: "Reliance Industries Limited",
      companyWebsite: "https://www.ril.com",
      expectedCurrency: "INR",
      sourceUrl: "https://www.ril.com/sites/default/files/2025-10/H1FY26-Results.pdf",
      sourceTitle: "Reliance Industries H1 FY26 Consolidated Financial Results",
      targetMetrics: new Set(["operatingCashFlow", "investingCashFlow", "financingCashFlow", "capitalExpenditure", "freeCashFlow"]),
    });

    expect(extracted.candidates).toHaveLength(4);
    expect(extracted.candidates.find((c) => c.metric === "operatingCashFlow")?.originalValue).toBe(84123);
    expect(extracted.candidates.find((c) => c.metric === "investingCashFlow")?.originalValue).toBe(-62400);
    expect(extracted.candidates.find((c) => c.metric === "capitalExpenditure")?.originalValue).toBe(-55000);

    // Duplicate + cross-verification test
    const dupAndCross: RecoveryCandidate[] = [
      ...extracted.candidates,
      // Exact duplicate from same URL -> must be deduplicated
      extracted.candidates[0],
      // Independent exchange filing confirming OCF within 2% -> verified_multi_source
      {
        ...extracted.candidates[0],
        sourceUrl: "https://nsearchives.nseindia.com/corporate/RELIANCE_H1FY26.pdf",
        sourceTitle: "NSE Filing - Reliance H1 FY26",
        sourceTier: "exchange_filing",
      },
      // Unverified random blog -> must be rejected
      {
        metric: "freeCashFlow",
        originalValue: 99999,
        normalizedValue: 999_990_000_000,
        originalUnit: "crore",
        currency: "INR",
        reportingPeriod: "Quarterly",
        frequency: "quarterly",
        isCumulative: false,
        consolidationBasis: "consolidated",
        sourceUrl: "https://randomblog.example.com/ril-guess",
        sourceTitle: "Random Blog Guess",
        sourceTier: "other",
        retrievedAt: new Date().toISOString(),
      },
    ];

    const { verified, rejected } = verifyRecoveredCandidates(dupAndCross);
    const ocf = verified.find((m) => m.metric === "operatingCashFlow");
    expect(ocf?.validationStatus).toBe("verified_multi_source");
    expect(ocf?.provenance).toBe("tavily_verified");
    expect(ocf?.crossVerifiedBy).toHaveLength(1);
    expect(ocf?.frequency).toBe("half_year");
    expect(ocf?.isCumulative).toBe(true);

    // FCF derived deterministically from verified OCF (84,123) and CapEx (-55,000) -> 29,123 crore (labelled "estimated")
    const fcf = verified.find((m) => m.metric === "freeCashFlow");
    expect(fcf?.originalValue).toBe(29123);
    expect(fcf?.provenance).toBe("estimated");

    // Unverified blog candidate rejected
    expect(rejected.some((r) => r.sourceUrl.includes("randomblog.example.com"))).toBe(true);
  });

  it("classifies source trust tiers accurately and returns empty when no valid data found", () => {
    expect(classifySourceTier("https://www.ril.com/ir/results.pdf", "https://www.ril.com")).toBe("official_ir");
    expect(classifySourceTier("https://nsearchives.nseindia.com/filing.pdf")).toBe("exchange_filing");
    expect(classifySourceTier("https://www.screener.in/company/RELIANCE/consolidated/")).toBe("trusted_financial");
    expect(classifySourceTier("https://unknown-site.example.org/post")).toBe("other");

    // Unavailable fallback result: text with no valid numbers -> returns empty without fabricating 0
    const empty = extractCandidatesFromText("Reliance Industries Limited consolidated overview with no cash flow numbers.", {
      symbol: "RELIANCE.NS",
      companyName: "Reliance Industries Limited",
      companyWebsite: "https://www.ril.com",
      expectedCurrency: "INR",
      sourceUrl: "https://www.ril.com/overview",
      sourceTitle: "Reliance Industries Overview",
      targetMetrics: new Set(["operatingCashFlow"]),
    });
    expect(empty.candidates).toEqual([]);
  });
});

