/**
 * Multi-Provider Financial Data Coverage Test
 *
 * Tests 6 benchmark companies across India (NSE), USA, and Japan (TSE):
 *   RELIANCE.NS, TCS.NS, INFY.NS, NVDA, AAPL, 7203.T
 *
 * For each company & applicable provider (yfinance, FMP, EODHD):
 *   - Historical daily OHLCV (5 years): count, date range, missing/invalid fields
 *   - Financial statements: 5 annual + 8 quarterly (income, balance sheet, cash flow)
 *   - Company profile: name, exchange, currency, sector, industry
 *   - Financial ratios, dividends & stock splits
 *
 * Outputs:
 *   - Readable console summary
 *   - JSON report at `backend/reports/provider-coverage-report.json`
 *
 * Usage:
 *   npm run check:coverage
 *   npm run check:coverage -- RELIANCE.NS NVDA
 */

import fs from "node:fs";
import path from "node:path";
import type { BalanceSheet, CashFlowStatement, DataResult, DataStatus, IncomeStatement, PricePoint } from "../src/types/financial.types";
import { eodhdProvider } from "../src/services/providers/eodhd.provider";
import { fmpProvider } from "../src/services/providers/fmp.provider";
import { MARKET_ROUTING } from "../src/services/providers/provider.router";
import { resolveSymbol, type FinancialDataProvider, type ProviderId } from "../src/services/providers/types";
import { yfinanceProvider } from "../src/services/providers/yfinance.provider";

const DEFAULT_SYMBOLS = ["RELIANCE.NS", "TCS.NS", "INFY.NS", "NVDA", "AAPL", "7203.T"];
const ALL_PROVIDERS: FinancialDataProvider[] = [yfinanceProvider, fmpProvider, eodhdProvider];

interface PriceCoverage {
  status: DataStatus;
  recordCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  yearsCovered: number | null;
  missingOhlcvFields: Record<string, number>;
  invalidRecords: number;
  reason?: string;
}

interface StatementCoverage {
  status: DataStatus;
  requestedPeriods: number;
  availablePeriods: number;
  currencies: string[];
  missingKeyFields: string[];
  reason?: string;
}

interface ProfileCoverage {
  status: DataStatus;
  companyName: string | null;
  exchange: string | null;
  currency: string | null;
  sector: string | null;
  industry: string | null;
  missingFields: string[];
  reason?: string;
}

interface ProviderCompanyReport {
  symbol: string;
  market: string;
  exchange: string;
  provider: ProviderId;
  providerName: string;
  configured: boolean;
  marketSupported: boolean;
  overallStatus: "COMPLETE" | "PARTIAL" | "UNAVAILABLE" | "MISSING_CREDENTIALS" | "SUBSCRIPTION_RESTRICTED" | "RATE_LIMITED" | "SKIPPED_MARKET";
  profile: ProfileCoverage;
  historicalPrices: PriceCoverage;
  statements: {
    annualIncome: StatementCoverage;
    quarterlyIncome: StatementCoverage;
    annualBalanceSheet: StatementCoverage;
    quarterlyBalanceSheet: StatementCoverage;
    annualCashFlow: StatementCoverage;
    quarterlyCashFlow: StatementCoverage;
  };
  ratiosStatus: DataStatus;
  corporateActions: {
    status: DataStatus;
    dividendsCount: number;
    splitsCount: number;
    reason?: string;
  };
  missingFieldsSummary: string[];
  durationMs: number;
}

function inspectPrices(res: DataResult<PricePoint[]>): PriceCoverage {
  if (res.status !== "available" || !res.data?.length) {
    return {
      status: res.status,
      recordCount: 0,
      earliestDate: null,
      latestDate: null,
      yearsCovered: null,
      missingOhlcvFields: {},
      invalidRecords: 0,
      reason: res.reason,
    };
  }
  const pts = res.data;
  const earliest = pts[0].date;
  const latest = pts[pts.length - 1].date;
  const yearsCovered = Number(((new Date(latest).getTime() - new Date(earliest).getTime()) / (365.25 * 86_400_000)).toFixed(2));

  const missingOhlcvFields: Record<string, number> = { open: 0, high: 0, low: 0, close: 0, volume: 0 };
  let invalidRecords = 0;

  for (const p of pts) {
    if (p.open == null) missingOhlcvFields.open += 1;
    if (p.high == null) missingOhlcvFields.high += 1;
    if (p.low == null) missingOhlcvFields.low += 1;
    if (p.close == null || !Number.isFinite(p.close)) missingOhlcvFields.close += 1;
    if (p.volume == null) missingOhlcvFields.volume += 1;
    if (p.close <= 0 || (p.high != null && p.low != null && p.high < p.low)) invalidRecords += 1;
  }

  return { status: "available", recordCount: pts.length, earliestDate: earliest, latestDate: latest, yearsCovered, missingOhlcvFields, invalidRecords };
}

function inspectStatement<T extends { currency: string | null }>(
  res: DataResult<T[]>,
  requestedPeriods: number,
  keyFields: Array<keyof T>,
): StatementCoverage {
  if (res.status !== "available" || !res.data?.length) {
    return {
      status: res.status,
      requestedPeriods,
      availablePeriods: 0,
      currencies: [],
      missingKeyFields: keyFields.map(String),
      reason: res.reason,
    };
  }
  const rows = res.data;
  const currencies = [...new Set(rows.map((r) => r.currency).filter((c): c is string => Boolean(c)))];
  // Flag a field as missing if it is null/undefined in the latest period (or across all periods).
  const latest = rows[0];
  const missingKeyFields = keyFields
    .filter((f) => latest[f] == null)
    .map(String);

  return {
    status: "available",
    requestedPeriods,
    availablePeriods: rows.length,
    currencies,
    missingKeyFields,
  };
}

function summarizeStatus(report: Omit<ProviderCompanyReport, "overallStatus" | "missingFieldsSummary">): ProviderCompanyReport["overallStatus"] {
  if (!report.configured) return "MISSING_CREDENTIALS";
  if (!report.marketSupported) return "SKIPPED_MARKET";

  const statuses: DataStatus[] = [
    report.profile.status,
    report.historicalPrices.status,
    report.statements.annualIncome.status,
    report.statements.quarterlyIncome.status,
    report.statements.annualBalanceSheet.status,
    report.statements.quarterlyBalanceSheet.status,
    report.statements.annualCashFlow.status,
    report.statements.quarterlyCashFlow.status,
  ];

  const availableCount = statuses.filter((s) => s === "available").length;
  if (availableCount === 0) {
    if (statuses.includes("rate_limited")) return "RATE_LIMITED";
    if (statuses.includes("subscription_restricted")) return "SUBSCRIPTION_RESTRICTED";
    if (statuses.includes("missing_credentials")) return "MISSING_CREDENTIALS";
    return "UNAVAILABLE";
  }

  const pricesFull = (report.historicalPrices.yearsCovered ?? 0) >= 4.5 && report.historicalPrices.invalidRecords === 0;
  const stmtsFull =
    report.statements.annualIncome.availablePeriods >= 4 &&
    report.statements.annualBalanceSheet.availablePeriods >= 4 &&
    report.statements.annualCashFlow.availablePeriods >= 4 &&
    report.statements.quarterlyIncome.availablePeriods >= 4;
  const profileFull = report.profile.status === "available" && report.profile.missingFields.length === 0;

  return availableCount === statuses.length && pricesFull && stmtsFull && profileFull ? "COMPLETE" : "PARTIAL";
}

async function testProviderForSymbol(provider: FinancialDataProvider, symbol: string): Promise<ProviderCompanyReport> {
  const started = Date.now();
  const resolved = resolveSymbol(symbol);
  const configured = provider.isConfigured();
  const marketSupported = provider.supportsMarket(resolved.market);

  if (!configured || !marketSupported) {
    const status: DataStatus = !configured ? "missing_credentials" : "unavailable";
    const reason = !configured
      ? `${provider.displayName} API key/service is not configured`
      : `${provider.displayName} is configured for US stocks only (skipped for ${resolved.market})`;
    const emptyStmt = (req: number): StatementCoverage => ({ status, requestedPeriods: req, availablePeriods: 0, currencies: [], missingKeyFields: [], reason });
    return {
      symbol: resolved.normalizedSymbol,
      market: resolved.market,
      exchange: resolved.exchange,
      provider: provider.id,
      providerName: provider.displayName,
      configured,
      marketSupported,
      overallStatus: !configured ? "MISSING_CREDENTIALS" : "SKIPPED_MARKET",
      profile: { status, companyName: null, exchange: null, currency: null, sector: null, industry: null, missingFields: [], reason },
      historicalPrices: { status, recordCount: 0, earliestDate: null, latestDate: null, yearsCovered: null, missingOhlcvFields: {}, invalidRecords: 0, reason },
      statements: {
        annualIncome: emptyStmt(5),
        quarterlyIncome: emptyStmt(8),
        annualBalanceSheet: emptyStmt(5),
        quarterlyBalanceSheet: emptyStmt(8),
        annualCashFlow: emptyStmt(5),
        quarterlyCashFlow: emptyStmt(8),
      },
      ratiosStatus: status,
      corporateActions: { status, dividendsCount: 0, splitsCount: 0, reason },
      missingFieldsSummary: [],
      durationMs: Date.now() - started,
    };
  }

  const [profileRes, historyRes, annInc, qtrInc, annBal, qtrBal, annCf, qtrCf, ratiosRes, actionsRes] = await Promise.all([
    provider.getCompanyProfile(symbol),
    provider.getHistoricalPrices(symbol, 5),
    provider.getIncomeStatements(symbol, "annual", 5),
    provider.getIncomeStatements(symbol, "quarterly", 8),
    provider.getBalanceSheets(symbol, "annual", 5),
    provider.getBalanceSheets(symbol, "quarterly", 8),
    provider.getCashFlowStatements(symbol, "annual", 5),
    provider.getCashFlowStatements(symbol, "quarterly", 8),
    provider.getFinancialRatios(symbol),
    provider.getCorporateActions(symbol),
  ]);

  const p = profileRes.data;
  const profileMissing: string[] = [];
  if (p) {
    if (!p.companyName) profileMissing.push("companyName");
    if (!p.exchange) profileMissing.push("exchange");
    if (!p.currency) profileMissing.push("currency");
    if (!p.sector) profileMissing.push("sector");
    if (!p.industry) profileMissing.push("industry");
  }

  const profile: ProfileCoverage = {
    status: profileRes.status,
    companyName: p?.companyName ?? null,
    exchange: p?.exchange ?? null,
    currency: p?.currency ?? null,
    sector: p?.sector ?? null,
    industry: p?.industry ?? null,
    missingFields: profileMissing,
    reason: profileRes.reason,
  };

  const historicalPrices = inspectPrices(historyRes);

  const statements = {
    annualIncome: inspectStatement<IncomeStatement>(annInc, 5, ["revenue", "grossProfit", "operatingIncome", "netIncome", "epsDiluted"]),
    quarterlyIncome: inspectStatement<IncomeStatement>(qtrInc, 8, ["revenue", "operatingIncome", "netIncome"]),
    annualBalanceSheet: inspectStatement<BalanceSheet>(annBal, 5, ["totalAssets", "totalLiabilities", "totalEquity", "totalDebt", "cashAndEquivalents"]),
    quarterlyBalanceSheet: inspectStatement<BalanceSheet>(qtrBal, 8, ["totalAssets", "totalEquity", "totalDebt"]),
    annualCashFlow: inspectStatement<CashFlowStatement>(annCf, 5, ["operatingCashFlow", "capitalExpenditure", "freeCashFlow"]),
    quarterlyCashFlow: inspectStatement<CashFlowStatement>(qtrCf, 8, ["operatingCashFlow", "freeCashFlow"]),
  };

  const missingFieldsSummary: string[] = [];
  if (profileMissing.length) missingFieldsSummary.push(`profile(${profileMissing.join(", ")})`);
  if (statements.annualIncome.status === "available" && statements.annualIncome.missingKeyFields.length) {
    missingFieldsSummary.push(`annualIncome(${statements.annualIncome.missingKeyFields.join(", ")})`);
  }
  if (statements.annualBalanceSheet.status === "available" && statements.annualBalanceSheet.missingKeyFields.length) {
    missingFieldsSummary.push(`annualBalance(${statements.annualBalanceSheet.missingKeyFields.join(", ")})`);
  }
  if (statements.annualCashFlow.status === "available" && statements.annualCashFlow.missingKeyFields.length) {
    missingFieldsSummary.push(`annualCashFlow(${statements.annualCashFlow.missingKeyFields.join(", ")})`);
  }

  const base = {
    symbol: resolved.normalizedSymbol,
    market: resolved.market,
    exchange: resolved.exchange,
    provider: provider.id,
    providerName: provider.displayName,
    configured,
    marketSupported,
    profile,
    historicalPrices,
    statements,
    ratiosStatus: ratiosRes.status,
    corporateActions: {
      status: actionsRes.status,
      dividendsCount: actionsRes.data?.dividends.length ?? 0,
      splitsCount: actionsRes.data?.splits.length ?? 0,
      reason: actionsRes.reason,
    },
    durationMs: Date.now() - started,
  };

  return {
    ...base,
    overallStatus: summarizeStatus(base),
    missingFieldsSummary,
  };
}

function printReadableSummary(reports: ProviderCompanyReport[]): void {
  console.log("\n======================================================================");
  console.log("  VerdictAI Multi-Provider Financial Data Coverage Summary");
  console.log("======================================================================\n");

  for (const r of reports) {
    if (r.overallStatus === "SKIPPED_MARKET") continue;
    const priceLine =
      r.historicalPrices.status === "available"
        ? `${r.historicalPrices.yearsCovered} yrs (${r.historicalPrices.recordCount} rows, ${r.historicalPrices.earliestDate} -> ${r.historicalPrices.latestDate})`
        : `${r.historicalPrices.status.toUpperCase()}${r.historicalPrices.reason ? ` (${r.historicalPrices.reason.slice(0, 90)})` : ""}`;

    const stmtLine = (s: StatementCoverage) =>
      s.status === "available" ? `${s.availablePeriods}/${s.requestedPeriods} periods (${s.currencies.join(",") || "curr n/a"})` : s.status.toUpperCase();

    console.log(`Company: ${r.symbol}  [${r.market} / ${r.exchange}]`);
    console.log(`Provider: ${r.provider} (${r.providerName})`);
    console.log(`Profile: ${r.profile.status === "available" ? `${r.profile.companyName ?? "n/a"} | ${r.profile.currency ?? "?"} | ${r.profile.sector ?? "?"}` : r.profile.status.toUpperCase()}`);
    console.log(`Historical prices: ${priceLine}`);
    console.log(`Annual income statements: ${stmtLine(r.statements.annualIncome)}`);
    console.log(`Quarterly income statements: ${stmtLine(r.statements.quarterlyIncome)}`);
    console.log(`Balance sheet: Annual ${stmtLine(r.statements.annualBalanceSheet)} | Quarterly ${stmtLine(r.statements.quarterlyBalanceSheet)}`);
    console.log(`Cash flow: Annual ${stmtLine(r.statements.annualCashFlow)} | Quarterly ${stmtLine(r.statements.quarterlyCashFlow)}`);
    console.log(`Ratios: ${r.ratiosStatus.toUpperCase()} | Dividends: ${r.corporateActions.dividendsCount} | Splits: ${r.corporateActions.splitsCount}`);
    console.log(`Missing fields: ${r.missingFieldsSummary.length ? r.missingFieldsSummary.join("; ") : "None"}`);
    console.log(`Status: ${r.overallStatus} (${r.durationMs}ms)`);
    console.log("----------------------------------------------------------------------");
  }
}

async function main() {
  const symbols = process.argv.slice(2).length ? process.argv.slice(2).map((s) => s.toUpperCase()) : DEFAULT_SYMBOLS;
  const reports: ProviderCompanyReport[] = [];

  console.log(`Running multi-provider coverage tests for: ${symbols.join(", ")}`);
  console.log("Configured providers:", ALL_PROVIDERS.map((p) => `${p.id}=${p.isConfigured() ? "enabled" : "not_configured"}`).join(", "));

  for (const symbol of symbols) {
    for (const provider of ALL_PROVIDERS) {
      const report = await testProviderForSymbol(provider, symbol);
      reports.push(report);
    }
  }

  printReadableSummary(reports);

  const outDir = path.resolve(__dirname, "../reports");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "provider-coverage-report.json");
  const payload = {
    generatedAt: new Date().toISOString(),
    routingPolicy: MARKET_ROUTING,
    symbolsTested: symbols,
    providerConfig: Object.fromEntries(ALL_PROVIDERS.map((p) => [p.id, p.isConfigured()])),
    results: reports,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");
  console.log(`\nJSON coverage report written to: ${outPath}\n`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Coverage test failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

