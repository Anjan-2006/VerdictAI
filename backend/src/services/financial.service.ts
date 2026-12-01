import { env } from "../config/env";
import { TtlCache } from "../utils/cache";
import { ProviderError } from "../utils/errors";
import { createHttpClient, requestWithRetry } from "../utils/http";
import { logger } from "../utils/logger";
import { isRecord, pickBoolean, pickNumber, pickString, round, safeRatio, type RawRecord } from "../utils/normalize";
import type {
  BalanceSheet,
  CashFlowStatement,
  CompanyProfile,
  DataResult,
  DerivedFinancialMetrics,
  FinancialData,
  FinancialRatios,
  IncomeStatement,
  KeyMetrics,
  PricePoint,
  StatementBase,
  StockData,
  StockPerformance,
  StockQuote,
} from "../types/financial.types";

/**
 * Financial Modeling Prep integration (current "stable" API).
 * Docs: https://site.financialmodelingprep.com/developer/docs
 *
 * Endpoints used (all part of the documented stable API):
 *   /stable/profile                       company profile
 *   /stable/quote                         latest quote
 *   /stable/historical-price-eod/light    daily close + volume
 *   /stable/income-statement              annual income statements
 *   /stable/balance-sheet-statement       annual balance sheets
 *   /stable/cash-flow-statement           annual cash flow statements
 *   /stable/key-metrics                   annual key metrics
 *   /stable/ratios                        annual financial ratios
 *   /stable/search-symbol                 ticker search
 *
 * Plan notes: the free plan is limited to ~250 requests/day, annual data,
 * up to 5 records per statement, and a restricted symbol universe. Requests the
 * plan does not cover (HTTP 402 / "Premium" / "Special Endpoint") are reported
 * as UNAVAILABLE with the provider's reason instead of failing the research.
 */

export const FMP_BASE_URL = "https://financialmodelingprep.com/stable";
const STATEMENT_LIMIT = 5; // free plan maximum
const PROVIDER_NAME = "Financial Modeling Prep" as const;

// API key goes in a header (documented by FMP) so it never appears in URLs or logs.
const client = createHttpClient(FMP_BASE_URL, env.FMP_API_KEY ? { apikey: env.FMP_API_KEY } : {});
const cache = new TtlCache<unknown>(10 * 60 * 1000);

/** Public, key-free URL for a request - stored as the citation URL for FMP facts. */
export function fmpSourceUrl(endpoint: string, params: Record<string, string | number>): string {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)])).toString();
  return `${FMP_BASE_URL}${endpoint}?${qs}`;
}

/**
 * Low-level GET. FMP sometimes reports errors with HTTP 200 and a body like
 * { "Error Message": "..." } or a plain-text string, so those are detected here.
 */
async function fmpGet(endpoint: string, params: Record<string, string | number>): Promise<unknown> {
  const cacheKey = fmpSourceUrl(endpoint, params);
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  const data = await requestWithRetry<unknown>("fmp", client, { method: "GET", url: endpoint, params });

  if (isRecord(data) && typeof data["Error Message"] === "string") {
    const msg = data["Error Message"];
    const kind = /invalid api key/i.test(msg) ? "auth" : /premium|subscription|upgrade|legacy|special endpoint/i.test(msg) ? "subscription" : "bad_response";
    throw new ProviderError("fmp", kind, msg);
  }
  if (typeof data === "string") {
    const kind = /premium|subscription|upgrade|special endpoint|restricted/i.test(data) ? "subscription" : "bad_response";
    throw new ProviderError("fmp", kind, data.slice(0, 300));
  }

  cache.set(cacheKey, data);
  return data;
}

function asRecords(data: unknown): RawRecord[] {
  if (Array.isArray(data)) return data.filter(isRecord);
  if (isRecord(data)) {
    // Some endpoints wrap results ({ historical: [...] }) - accept both shapes.
    const inner = data.historical ?? data.data;
    if (Array.isArray(inner)) return inner.filter(isRecord);
    return [data];
  }
  return [];
}

/**
 * Executes a fetch and wraps the outcome in a DataResult.
 * - auth errors are rethrown (the whole integration is misconfigured)
 * - subscription / not-found / empty data => "unavailable" with reason
 * - other failures => "error" with reason
 */
async function toDataResult<T>(
  endpoint: string,
  params: Record<string, string | number>,
  map: (records: RawRecord[]) => T | null,
): Promise<DataResult<T>> {
  const source = { provider: PROVIDER_NAME, endpoint: fmpSourceUrl(endpoint, params), retrievedAt: new Date().toISOString() };
  if (!env.FMP_API_KEY) {
    return { status: "missing_credentials", data: null, reason: "FMP_API_KEY is not configured", source };
  }
  try {
    const records = asRecords(await fmpGet(endpoint, params));
    const mapped = records.length ? map(records) : null;
    if (mapped == null || (Array.isArray(mapped) && mapped.length === 0)) {
      return { status: "unavailable", data: null, reason: "Provider returned no data for this request", source };
    }
    return { status: "available", data: mapped, source };
  } catch (err) {
    if (err instanceof ProviderError && err.kind === "auth") {
      return { status: "missing_credentials", data: null, reason: `FMP rejected API key: ${err.message}`, source };
    }
    const reason = err instanceof Error ? err.message : String(err);
    if (err instanceof ProviderError && err.kind === "subscription") {
      logger.warn({ endpoint, symbol: params.symbol, reason }, "FMP endpoint restricted by subscription");
      return { status: "subscription_restricted", data: null, reason: `Not available on current FMP plan: ${reason}`, source };
    }
    if (err instanceof ProviderError && err.kind === "rate_limit") {
      logger.warn({ endpoint, symbol: params.symbol, reason }, "FMP rate limit reached");
      return { status: "rate_limited", data: null, reason, source };
    }
    const unavailable = err instanceof ProviderError && err.kind === "not_found";
    logger.warn({ endpoint, symbol: params.symbol, reason }, unavailable ? "FMP data unavailable" : "FMP request failed");
    return {
      status: unavailable ? "unavailable" : "error",
      data: null,
      reason: unavailable ? `Symbol or dataset not found on FMP: ${reason}` : reason,
      source,
    };
  }
}

// ---------------------------------------------------------------------------
// Normalizers (exported for unit testing)
// ---------------------------------------------------------------------------

function statementBase(r: RawRecord, frequency: "annual" | "quarterly" = "annual"): StatementBase {
  return {
    date: pickString(r, "date"),
    fiscalYear: pickString(r, "fiscalYear", "calendarYear"),
    period: pickString(r, "period"),
    frequency,
    currency: pickString(r, "reportedCurrency"),
    units: "absolute",
  };
}

export function normalizeProfile(r: RawRecord): CompanyProfile {
  return {
    symbol: pickString(r, "symbol") ?? "",
    companyName: pickString(r, "companyName"),
    exchange: pickString(r, "exchange", "exchangeShortName"),
    currency: pickString(r, "currency"),
    sector: pickString(r, "sector"),
    industry: pickString(r, "industry"),
    country: pickString(r, "country"),
    ceo: pickString(r, "ceo"),
    website: pickString(r, "website"),
    description: pickString(r, "description"),
    fullTimeEmployees: pickNumber(r, "fullTimeEmployees"),
    ipoDate: pickString(r, "ipoDate"),
    marketCap: pickNumber(r, "marketCap", "mktCap"),
    beta: pickNumber(r, "beta"),
    image: pickString(r, "image"),
    isEtf: pickBoolean(r, "isEtf"),
    isActivelyTrading: pickBoolean(r, "isActivelyTrading"),
  };
}

export function normalizeQuote(r: RawRecord): StockQuote {
  const ts = pickNumber(r, "timestamp");
  return {
    symbol: pickString(r, "symbol") ?? "",
    name: pickString(r, "name"),
    price: pickNumber(r, "price"),
    change: pickNumber(r, "change"),
    changePercent: pickNumber(r, "changePercentage", "changesPercentage"),
    open: pickNumber(r, "open"),
    previousClose: pickNumber(r, "previousClose"),
    dayLow: pickNumber(r, "dayLow"),
    dayHigh: pickNumber(r, "dayHigh"),
    yearLow: pickNumber(r, "yearLow"),
    yearHigh: pickNumber(r, "yearHigh"),
    volume: pickNumber(r, "volume"),
    marketCap: pickNumber(r, "marketCap"),
    priceAvg50: pickNumber(r, "priceAvg50"),
    priceAvg200: pickNumber(r, "priceAvg200"),
    timestamp: ts ? new Date(ts * 1000).toISOString() : null,
  };
}

export function normalizePricePoints(records: RawRecord[]): PricePoint[] {
  return records
    .map((r) => ({ date: pickString(r, "date"), close: pickNumber(r, "price", "close", "adjClose"), volume: pickNumber(r, "volume") }))
    .filter((p): p is PricePoint => p.date !== null && p.close !== null)
    .sort((a, b) => a.date.localeCompare(b.date)); // ascending by date
}

export function normalizeIncomeStatement(r: RawRecord): IncomeStatement {
  return {
    ...statementBase(r),
    revenue: pickNumber(r, "revenue"),
    costOfRevenue: pickNumber(r, "costOfRevenue"),
    grossProfit: pickNumber(r, "grossProfit"),
    researchAndDevelopment: pickNumber(r, "researchAndDevelopmentExpenses"),
    operatingExpenses: pickNumber(r, "operatingExpenses"),
    operatingIncome: pickNumber(r, "operatingIncome"),
    ebitda: pickNumber(r, "ebitda"),
    interestExpense: pickNumber(r, "interestExpense"),
    netIncome: pickNumber(r, "netIncome"),
    eps: pickNumber(r, "eps"),
    epsDiluted: pickNumber(r, "epsDiluted", "epsdiluted"),
  };
}

export function normalizeBalanceSheet(r: RawRecord): BalanceSheet {
  return {
    ...statementBase(r),
    cashAndEquivalents: pickNumber(r, "cashAndCashEquivalents"),
    cashAndShortTermInvestments: pickNumber(r, "cashAndShortTermInvestments"),
    totalCurrentAssets: pickNumber(r, "totalCurrentAssets"),
    totalCurrentLiabilities: pickNumber(r, "totalCurrentLiabilities"),
    totalAssets: pickNumber(r, "totalAssets"),
    totalLiabilities: pickNumber(r, "totalLiabilities"),
    totalEquity: pickNumber(r, "totalStockholdersEquity", "totalEquity"),
    shortTermDebt: pickNumber(r, "shortTermDebt"),
    longTermDebt: pickNumber(r, "longTermDebt"),
    totalDebt: pickNumber(r, "totalDebt"),
    netDebt: pickNumber(r, "netDebt"),
  };
}

export function normalizeCashFlow(r: RawRecord): CashFlowStatement {
  return {
    ...statementBase(r),
    operatingCashFlow: pickNumber(r, "operatingCashFlow", "netCashProvidedByOperatingActivities"),
    investingCashFlow: pickNumber(r, "netCashProvidedByInvestingActivities", "netCashUsedForInvestingActivites"),
    financingCashFlow: pickNumber(r, "netCashProvidedByFinancingActivities", "netCashUsedProvidedByFinancingActivities"),
    capitalExpenditure: pickNumber(r, "capitalExpenditure"),
    freeCashFlow: pickNumber(r, "freeCashFlow"),
    dividendsPaid: pickNumber(r, "commonDividendsPaid", "netDividendsPaid", "dividendsPaid"),
    stockRepurchased: pickNumber(r, "commonStockRepurchased"),
    stockBasedCompensation: pickNumber(r, "stockBasedCompensation"),
  };
}

export function normalizeKeyMetrics(r: RawRecord): KeyMetrics {
  return {
    date: pickString(r, "date"),
    fiscalYear: pickString(r, "fiscalYear", "calendarYear"),
    marketCap: pickNumber(r, "marketCap"),
    enterpriseValue: pickNumber(r, "enterpriseValue"),
    evToSales: pickNumber(r, "evToSales"),
    evToEbitda: pickNumber(r, "evToEBITDA", "enterpriseValueOverEBITDA"),
    netDebtToEbitda: pickNumber(r, "netDebtToEBITDA"),
    currentRatio: pickNumber(r, "currentRatio"),
    returnOnEquity: pickNumber(r, "returnOnEquity", "roe"),
    returnOnAssets: pickNumber(r, "returnOnAssets"),
    returnOnInvestedCapital: pickNumber(r, "returnOnInvestedCapital", "roic"),
    freeCashFlowYield: pickNumber(r, "freeCashFlowYield"),
    earningsYield: pickNumber(r, "earningsYield"),
  };
}

export function normalizeRatios(r: RawRecord): FinancialRatios {
  return {
    date: pickString(r, "date"),
    fiscalYear: pickString(r, "fiscalYear", "calendarYear"),
    grossProfitMargin: pickNumber(r, "grossProfitMargin"),
    operatingProfitMargin: pickNumber(r, "operatingProfitMargin"),
    netProfitMargin: pickNumber(r, "netProfitMargin"),
    priceToEarnings: pickNumber(r, "priceToEarningsRatio", "priceEarningsRatio"),
    priceToBook: pickNumber(r, "priceToBookRatio"),
    priceToSales: pickNumber(r, "priceToSalesRatio"),
    debtToEquity: pickNumber(r, "debtToEquityRatio", "debtEquityRatio"),
    dividendYield: pickNumber(r, "dividendYield"),
  };
}

const byDateDesc = <T extends { date: string | null }>(a: T, b: T) => (b.date ?? "").localeCompare(a.date ?? "");

// ---------------------------------------------------------------------------
// Public fetch functions (one per data category)
// ---------------------------------------------------------------------------

export function getCompanyProfile(symbol: string): Promise<DataResult<CompanyProfile>> {
  return toDataResult("/profile", { symbol }, (records) => {
    const profile = normalizeProfile(records[0]);
    return profile.symbol ? profile : null;
  });
}

export function getStockQuote(symbol: string): Promise<DataResult<StockQuote>> {
  return toDataResult("/quote", { symbol }, (records) => normalizeQuote(records[0]));
}

export function getHistoricalPrices(symbol: string, days = 400): Promise<DataResult<PricePoint[]>> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return toDataResult("/historical-price-eod/light", { symbol, from: fmt(from), to: fmt(to) }, normalizePricePoints);
}

export function getIncomeStatements(
  symbol: string,
  period: "annual" | "quarter" = "annual",
  limit = period === "annual" ? STATEMENT_LIMIT : 8,
): Promise<DataResult<IncomeStatement[]>> {
  const frequency = period === "quarter" ? ("quarterly" as const) : ("annual" as const);
  return toDataResult("/income-statement", { symbol, period, limit }, (rs) =>
    rs.map((r) => ({ ...normalizeIncomeStatement(r), frequency })).sort(byDateDesc),
  );
}

export function getBalanceSheets(
  symbol: string,
  period: "annual" | "quarter" = "annual",
  limit = period === "annual" ? STATEMENT_LIMIT : 8,
): Promise<DataResult<BalanceSheet[]>> {
  const frequency = period === "quarter" ? ("quarterly" as const) : ("annual" as const);
  return toDataResult("/balance-sheet-statement", { symbol, period, limit }, (rs) =>
    rs.map((r) => ({ ...normalizeBalanceSheet(r), frequency })).sort(byDateDesc),
  );
}

export function getCashFlowStatements(
  symbol: string,
  period: "annual" | "quarter" = "annual",
  limit = period === "annual" ? STATEMENT_LIMIT : 8,
): Promise<DataResult<CashFlowStatement[]>> {
  const frequency = period === "quarter" ? ("quarterly" as const) : ("annual" as const);
  return toDataResult("/cash-flow-statement", { symbol, period, limit }, (rs) =>
    rs.map((r) => ({ ...normalizeCashFlow(r), frequency })).sort(byDateDesc),
  );
}

export function getFullHistoricalPrices(symbol: string, days = 1826): Promise<DataResult<PricePoint[]>> {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return toDataResult("/historical-price-eod/full", { symbol, from: fmt(from), to: fmt(to) }, (records) =>
    records
      .map((r): PricePoint => ({
        date: pickString(r, "date") ?? "",
        open: pickNumber(r, "open"),
        high: pickNumber(r, "high"),
        low: pickNumber(r, "low"),
        close: pickNumber(r, "close", "price") ?? NaN,
        adjClose: pickNumber(r, "adjClose", "close"),
        volume: pickNumber(r, "volume"),
      }))
      .filter((p) => p.date !== "" && Number.isFinite(p.close))
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
}

export function getKeyMetrics(symbol: string): Promise<DataResult<KeyMetrics[]>> {
  return toDataResult("/key-metrics", { symbol, period: "annual", limit: STATEMENT_LIMIT }, (rs) =>
    rs.map(normalizeKeyMetrics).sort(byDateDesc),
  );
}

export function getFinancialRatios(symbol: string): Promise<DataResult<FinancialRatios[]>> {
  return toDataResult("/ratios", { symbol, period: "annual", limit: STATEMENT_LIMIT }, (rs) =>
    rs.map(normalizeRatios).sort(byDateDesc),
  );
}

export interface SymbolSearchResult {
  symbol: string;
  name: string | null;
  exchange: string | null;
  currency: string | null;
}

export async function searchSymbol(query: string, limit = 10): Promise<SymbolSearchResult[]> {
  const data = await fmpGet("/search-symbol", { query, limit });
  return asRecords(data).map((r) => ({
    symbol: pickString(r, "symbol") ?? "",
    name: pickString(r, "name"),
    exchange: pickString(r, "exchange", "exchangeShortName"),
    currency: pickString(r, "currency"),
  }));
}

// ---------------------------------------------------------------------------
// Deterministic calculations on retrieved data
// ---------------------------------------------------------------------------

/** Growth/margin/leverage metrics computed from the most recent annual statements. */
export function computeDerivedMetrics(
  income: IncomeStatement[] | null,
  balance: BalanceSheet[] | null,
  cash: CashFlowStatement[] | null,
): DerivedFinancialMetrics {
  const i0 = income?.[0];
  const i1 = income?.[1];
  const iLast = income && income.length > 1 ? income[income.length - 1] : undefined;
  const b0 = balance?.[0];
  const c0 = cash?.[0];
  const years = income && income.length > 1 ? income.length - 1 : null;

  const growth = (cur: number | null | undefined, prev: number | null | undefined) =>
    cur != null && prev != null && prev !== 0 ? (cur - prev) / Math.abs(prev) : null;

  let cagr: number | null = null;
  if (years && i0?.revenue && iLast?.revenue && i0.revenue > 0 && iLast.revenue > 0) {
    cagr = (i0.revenue / iLast.revenue) ** (1 / years) - 1;
  }

  const fcf = c0?.freeCashFlow ?? (c0?.operatingCashFlow != null && c0?.capitalExpenditure != null ? c0.operatingCashFlow + c0.capitalExpenditure : null);

  return {
    latestFiscalYear: i0?.fiscalYear ?? i0?.date?.slice(0, 4) ?? null,
    revenueGrowthYoY: round(growth(i0?.revenue, i1?.revenue)),
    revenueCagr: round(cagr),
    revenueCagrYears: cagr != null ? years : null,
    netIncomeGrowthYoY: round(growth(i0?.netIncome, i1?.netIncome)),
    grossMargin: round(safeRatio(i0?.grossProfit, i0?.revenue)),
    operatingMargin: round(safeRatio(i0?.operatingIncome, i0?.revenue)),
    netMargin: round(safeRatio(i0?.netIncome, i0?.revenue)),
    freeCashFlowMargin: round(safeRatio(fcf, i0?.revenue)),
    debtToEquity: round(safeRatio(b0?.totalDebt, b0?.totalEquity)),
    netDebt: b0?.netDebt ?? (b0?.totalDebt != null && b0?.cashAndEquivalents != null ? b0.totalDebt - b0.cashAndEquivalents : null),
    currentRatio: round(safeRatio(b0?.totalCurrentAssets, b0?.totalCurrentLiabilities)),
  };
}

/** Price performance statistics computed from daily closes (ascending order). */
export function computeStockPerformance(history: PricePoint[] | null): StockPerformance | null {
  if (!history || history.length < 2) return null;
  const last = history[history.length - 1];
  const lastDate = new Date(last.date).getTime();

  // Close on/just before `daysAgo` calendar days before the last observation.
  const closeDaysAgo = (daysAgo: number): number | null => {
    const target = lastDate - daysAgo * 86_400_000;
    let candidate: PricePoint | null = null;
    for (const p of history) {
      if (new Date(p.date).getTime() <= target) candidate = p;
      else break;
    }
    return candidate?.close ?? null;
  };
  const ret = (prev: number | null) => (prev ? round(last.close / prev - 1) : null);

  const yearWindow = history.filter((p) => new Date(p.date).getTime() >= lastDate - 365 * 86_400_000);
  const closes = yearWindow.map((p) => p.close);
  const high = closes.length ? Math.max(...closes) : null;
  const low = closes.length ? Math.min(...closes) : null;

  // Annualized volatility from daily log returns.
  const logReturns: number[] = [];
  for (let i = 1; i < yearWindow.length; i++) logReturns.push(Math.log(yearWindow[i].close / yearWindow[i - 1].close));
  let vol: number | null = null;
  if (logReturns.length > 20) {
    const mean = logReturns.reduce((s, x) => s + x, 0) / logReturns.length;
    const variance = logReturns.reduce((s, x) => s + (x - mean) ** 2, 0) / (logReturns.length - 1);
    vol = Math.sqrt(variance) * Math.sqrt(252);
  }

  let peak = -Infinity;
  let maxDd = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    maxDd = Math.min(maxDd, c / peak - 1);
  }

  return {
    asOf: last.date,
    lastClose: last.close,
    return1M: ret(closeDaysAgo(30)),
    return3M: ret(closeDaysAgo(91)),
    return6M: ret(closeDaysAgo(182)),
    return1Y: ret(closeDaysAgo(365)),
    high52w: high,
    low52w: low,
    distanceFrom52wHigh: high ? round(last.close / high - 1) : null,
    annualizedVolatility: round(vol),
    maxDrawdown1Y: closes.length ? round(maxDd) : null,
    observations: history.length,
  };
}

// ---------------------------------------------------------------------------
// Aggregates
// ---------------------------------------------------------------------------

export async function getFinancialData(symbol: string): Promise<FinancialData> {
  const [incomeStatements, balanceSheets, cashFlowStatements, keyMetrics, ratios] = await Promise.all([
    getIncomeStatements(symbol),
    getBalanceSheets(symbol),
    getCashFlowStatements(symbol),
    getKeyMetrics(symbol),
    getFinancialRatios(symbol),
  ]);
  return {
    incomeStatements,
    balanceSheets,
    cashFlowStatements,
    keyMetrics,
    ratios,
    derived: computeDerivedMetrics(incomeStatements.data, balanceSheets.data, cashFlowStatements.data),
  };
}

export async function getStockData(symbol: string): Promise<StockData> {
  const [quote, history] = await Promise.all([getStockQuote(symbol), getHistoricalPrices(symbol)]);
  return { quote, history, performance: computeStockPerformance(history.data) };
}
