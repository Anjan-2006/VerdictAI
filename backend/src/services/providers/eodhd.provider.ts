import { env } from "../../config/env";
import { TtlCache } from "../../utils/cache";
import { ProviderError } from "../../utils/errors";
import { createHttpClient, requestWithRetry } from "../../utils/http";
import { logger } from "../../utils/logger";
import { isRecord, pickNumber, pickString, type RawRecord } from "../../utils/normalize";
import type {
  BalanceSheet,
  CashFlowStatement,
  CompanyProfile,
  DataResult,
  FinancialRatios,
  IncomeStatement,
  KeyMetrics,
  MarketRegion,
  PricePoint,
  StatementFrequency,
  StockQuote,
} from "../../types/financial.types";
import { resolveSymbol, type FinancialDataProvider } from "./types";

/**
 * EOD Historical Data (EODHD) adapter - https://eodhd.com/financial-apis/
 *
 * Endpoints used:
 *   /api/eod/{SYMBOL}             historical daily OHLCV
 *   /api/real-time/{SYMBOL}       latest quote
 *   /api/fundamentals/{SYMBOL}    profile, ratios, annual + quarterly statements
 *   /api/div/{SYMBOL}             historical dividends
 *   /api/splits/{SYMBOL}          historical stock splits
 *
 * Plan notes: EODHD free tier has daily call limits (~20/day) and restricts
 * fundamentals/statements to paid tiers. Missing credentials, subscription limits,
 * and rate limits are explicitly classified rather than treated as generic errors.
 */

const EODHD_BASE_URL = "https://eodhd.com/api";
const PROVIDER_NAME = "EODHD" as const;

const client = createHttpClient(EODHD_BASE_URL);
const cache = new TtlCache<unknown>(10 * 60 * 1000);

// Concurrency limiter (max 3 concurrent EODHD requests)
let active = 0;
const queue: Array<() => void> = [];
async function withConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 3) await new Promise<void>((resolve) => queue.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    queue.shift()?.();
  }
}

function publicUrl(path: string, params: Record<string, string | number>): string {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]): [string, string] => [k, String(v)])).toString();
  return `${EODHD_BASE_URL}${path}${qs ? `?${qs}` : ""}`;
}

function missingCredentials<T>(path: string, params: Record<string, string | number> = {}): DataResult<T> {
  return {
    status: "missing_credentials",
    data: null,
    reason: "EODHD_API_KEY is not configured",
    source: { provider: PROVIDER_NAME, endpoint: publicUrl(path, params), retrievedAt: new Date().toISOString() },
  };
}

async function eodhdGet<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
  const cacheKey = publicUrl(path, params);
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached as T;

  const data = await withConcurrency(() =>
    requestWithRetry<T>(
      "eodhd",
      client,
      {
        method: "GET",
        url: path,
        params: { ...params, fmt: "json", api_token: env.EODHD_API_KEY },
      },
      2,
    ),
  );
  cache.set(cacheKey, data);
  return data;
}

function errorToResult<T>(path: string, params: Record<string, string | number>, err: unknown): DataResult<T> {
  const source = { provider: PROVIDER_NAME, endpoint: publicUrl(path, params), retrievedAt: new Date().toISOString() };
  const reason = err instanceof Error ? err.message : String(err);
  if (err instanceof ProviderError) {
    if (err.kind === "subscription" || err.status === 402 || err.status === 403) {
      return { status: "subscription_restricted", data: null, reason: `Restricted on current EODHD plan: ${reason}`, source };
    }
    if (err.kind === "auth") {
      return { status: "missing_credentials", data: null, reason: `Invalid EODHD_API_KEY: ${reason}`, source };
    }
    if (err.kind === "rate_limit") {
      return { status: "rate_limited", data: null, reason, source };
    }
    if (err.kind === "not_found") {
      return { status: "unavailable", data: null, reason, source };
    }
  }
  logger.warn({ provider: PROVIDER_NAME, path, reason }, "EODHD request failed");
  return { status: "error", data: null, reason, source };
}

function extractStatementsMap(fundamentals: RawRecord, section: string, frequency: StatementFrequency): RawRecord[] {
  const financials = isRecord(fundamentals.Financials) ? fundamentals.Financials : null;
  const block = financials && isRecord(financials[section]) ? (financials[section] as RawRecord) : null;
  const freqKey = frequency === "annual" ? "yearly" : "quarterly";
  const periodMap = block && isRecord(block[freqKey]) ? (block[freqKey] as RawRecord) : null;
  if (!periodMap) return [];
  return Object.entries(periodMap)
    .filter(([, v]) => isRecord(v))
    .map(([dateKey, v]) => ({ date: dateKey, ...(v as RawRecord) }))
    .sort((a, b) => (pickString(b, "date") ?? "").localeCompare(pickString(a, "date") ?? ""));
}

async function fetchFundamentals(symbol: string): Promise<DataResult<RawRecord>> {
  const eodSym = resolveSymbol(symbol).eodhdSymbol;
  const path = `/fundamentals/${encodeURIComponent(eodSym)}`;
  if (!env.EODHD_API_KEY) return missingCredentials(path);
  const source = { provider: PROVIDER_NAME, endpoint: publicUrl(path, {}), retrievedAt: new Date().toISOString() };
  try {
    const data = await eodhdGet<unknown>(path);
    if (!isRecord(data) || !isRecord(data.General)) {
      return { status: "unavailable", data: null, reason: "EODHD returned no fundamentals for this symbol", source };
    }
    return { status: "available", data, source };
  } catch (err) {
    return errorToResult(path, {}, err);
  }
}

function inferPeriodLabel(date: string | null, frequency: StatementFrequency): string {
  if (frequency === "annual") return "FY";
  if (!date || date.length < 7) return "Q";
  const month = Number(date.slice(5, 7));
  if (!Number.isFinite(month) || month < 1 || month > 12) return "Q";
  return `Q${Math.floor((month - 1) / 3) + 1}`;
}

export const eodhdProvider: FinancialDataProvider = {
  id: "eodhd",
  displayName: PROVIDER_NAME,

  isConfigured() {
    return Boolean(env.EODHD_API_KEY);
  },

  supportsMarket(_market: MarketRegion) {
    return true;
  },

  async getCompanyProfile(symbol) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const general = isRecord(res.data.General) ? res.data.General : {};
    const highlights = isRecord(res.data.Highlights) ? res.data.Highlights : {};
    const technicals = isRecord(res.data.Technicals) ? res.data.Technicals : {};
    const profile: CompanyProfile = {
      symbol: symbol.toUpperCase(),
      companyName: pickString(general, "Name"),
      exchange: pickString(general, "Exchange"),
      currency: pickString(general, "CurrencyCode"),
      sector: pickString(general, "Sector"),
      industry: pickString(general, "Industry"),
      country: pickString(general, "CountryISO", "CountryName"),
      ceo: null,
      website: pickString(general, "WebURL"),
      description: pickString(general, "Description"),
      fullTimeEmployees: pickNumber(general, "FullTimeEmployees"),
      ipoDate: pickString(general, "IPODate"),
      marketCap: pickNumber(highlights, "MarketCapitalization"),
      beta: pickNumber(technicals, "Beta"),
      image: pickString(general, "LogoURL"),
      isEtf: pickString(general, "Type") === "ETF",
      isActivelyTrading: general.IsDelisted === false ? true : general.IsDelisted === true ? false : null,
    };
    return { status: "available", data: profile, source: res.source };
  },

  async getStockQuote(symbol) {
    const eodSym = resolveSymbol(symbol).eodhdSymbol;
    const path = `/real-time/${encodeURIComponent(eodSym)}`;
    if (!env.EODHD_API_KEY) return missingCredentials(path);
    const source = { provider: PROVIDER_NAME, endpoint: publicUrl(path, {}), retrievedAt: new Date().toISOString() };
    try {
      const data = await eodhdGet<unknown>(path);
      if (!isRecord(data) || pickNumber(data, "close") == null) {
        return { status: "unavailable", data: null, reason: "EODHD returned no live quote", source };
      }
      const ts = pickNumber(data, "timestamp");
      const quote: StockQuote = {
        symbol: symbol.toUpperCase(),
        name: null,
        price: pickNumber(data, "close"),
        change: pickNumber(data, "change"),
        changePercent: pickNumber(data, "change_p"),
        open: pickNumber(data, "open"),
        previousClose: pickNumber(data, "previousClose"),
        dayLow: pickNumber(data, "low"),
        dayHigh: pickNumber(data, "high"),
        yearLow: null,
        yearHigh: null,
        volume: pickNumber(data, "volume"),
        marketCap: null,
        priceAvg50: null,
        priceAvg200: null,
        timestamp: ts ? new Date(ts * 1000).toISOString() : null,
      };
      return { status: "available", data: quote, source };
    } catch (err) {
      return errorToResult(path, {}, err);
    }
  },

  async getHistoricalPrices(symbol, years = 5) {
    const eodSym = resolveSymbol(symbol).eodhdSymbol;
    const to = new Date();
    const from = new Date(to.getTime() - Math.round(years * 365.25) * 86_400_000);
    const params = { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), period: "d" };
    const path = `/eod/${encodeURIComponent(eodSym)}`;
    if (!env.EODHD_API_KEY) return missingCredentials(path, params);
    const source = { provider: PROVIDER_NAME, endpoint: publicUrl(path, params), retrievedAt: new Date().toISOString() };
    try {
      const data = await eodhdGet<unknown>(path, params);
      if (!Array.isArray(data) || !data.length) {
        return { status: "unavailable", data: null, reason: "EODHD returned no historical prices", source };
      }
      const points: PricePoint[] = data
        .filter(isRecord)
        .map((r) => ({
          date: pickString(r, "date") ?? "",
          open: pickNumber(r, "open"),
          high: pickNumber(r, "high"),
          low: pickNumber(r, "low"),
          close: pickNumber(r, "close") ?? NaN,
          adjClose: pickNumber(r, "adjusted_close"),
          volume: pickNumber(r, "volume"),
          currency: null,
        }))
        .filter((p) => p.date !== "" && Number.isFinite(p.close))
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!points.length) {
        return { status: "unavailable", data: null, reason: "EODHD returned no valid price points", source };
      }
      return { status: "available", data: points, source };
    } catch (err) {
      return errorToResult(path, params, err);
    }
  },

  async getIncomeStatements(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const defaultCurr = isRecord(res.data.General) ? pickString(res.data.General, "CurrencyCode") : null;
    const rows = extractStatementsMap(res.data, "Income_Statement", frequency)
      .slice(0, limit)
      .map((r): IncomeStatement => {
        const date = pickString(r, "date");
        return {
          date,
          fiscalYear: date ? date.slice(0, 4) : null,
          period: inferPeriodLabel(date, frequency),
          frequency,
          currency: pickString(r, "currency_symbol") ?? defaultCurr,
          units: "absolute",
          revenue: pickNumber(r, "totalRevenue"),
          costOfRevenue: pickNumber(r, "costOfRevenue"),
          grossProfit: pickNumber(r, "grossProfit"),
          researchAndDevelopment: pickNumber(r, "researchDevelopment"),
          operatingExpenses: pickNumber(r, "totalOperatingExpenses"),
          operatingIncome: pickNumber(r, "operatingIncome", "ebit"),
          ebitda: pickNumber(r, "ebitda"),
          interestExpense: pickNumber(r, "interestExpense"),
          netIncome: pickNumber(r, "netIncome"),
          eps: null,
          epsDiluted: null,
        };
      });
    if (!rows.length) return { status: "unavailable", data: null, reason: `EODHD returned no ${frequency} income statements`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getBalanceSheets(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const defaultCurr = isRecord(res.data.General) ? pickString(res.data.General, "CurrencyCode") : null;
    const rows = extractStatementsMap(res.data, "Balance_Sheet", frequency)
      .slice(0, limit)
      .map((r): BalanceSheet => {
        const date = pickString(r, "date");
        const stDebt = pickNumber(r, "shortTermDebt");
        const ltDebt = pickNumber(r, "longTermDebt", "longTermDebtTotal");
        const totalDebt = pickNumber(r, "shortLongTermDebtTotal") ?? (stDebt != null && ltDebt != null ? stDebt + ltDebt : null);
        return {
          date,
          fiscalYear: date ? date.slice(0, 4) : null,
          period: inferPeriodLabel(date, frequency),
          frequency,
          currency: pickString(r, "currency_symbol") ?? defaultCurr,
          units: "absolute",
          cashAndEquivalents: pickNumber(r, "cash", "cashAndEquivalents"),
          cashAndShortTermInvestments: pickNumber(r, "cashAndShortTermInvestments"),
          totalCurrentAssets: pickNumber(r, "totalCurrentAssets"),
          totalCurrentLiabilities: pickNumber(r, "totalCurrentLiabilities"),
          totalAssets: pickNumber(r, "totalAssets"),
          totalLiabilities: pickNumber(r, "totalLiab"),
          totalEquity: pickNumber(r, "totalStockholderEquity"),
          shortTermDebt: stDebt,
          longTermDebt: ltDebt,
          totalDebt,
          netDebt: pickNumber(r, "netDebt"),
        };
      });
    if (!rows.length) return { status: "unavailable", data: null, reason: `EODHD returned no ${frequency} balance sheets`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getCashFlowStatements(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const defaultCurr = isRecord(res.data.General) ? pickString(res.data.General, "CurrencyCode") : null;
    const rows = extractStatementsMap(res.data, "Cash_Flow", frequency)
      .slice(0, limit)
      .map((r): CashFlowStatement => {
        const date = pickString(r, "date");
        return {
          date,
          fiscalYear: date ? date.slice(0, 4) : null,
          period: inferPeriodLabel(date, frequency),
          frequency,
          currency: pickString(r, "currency_symbol") ?? defaultCurr,
          units: "absolute",
          operatingCashFlow: pickNumber(r, "totalCashFromOperatingActivities"),
          capitalExpenditure: pickNumber(r, "capitalExpenditures"),
          freeCashFlow: pickNumber(r, "freeCashFlow"),
          dividendsPaid: pickNumber(r, "dividendsPaid"),
          stockRepurchased: pickNumber(r, "salePurchaseOfStock"),
          stockBasedCompensation: pickNumber(r, "stockBasedCompensation"),
        };
      });
    if (!rows.length) return { status: "unavailable", data: null, reason: `EODHD returned no ${frequency} cash flow statements`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getKeyMetrics(symbol) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const hl = isRecord(res.data.Highlights) ? res.data.Highlights : {};
    const val = isRecord(res.data.Valuation) ? res.data.Valuation : {};
    const metric: KeyMetrics = {
      date: new Date().toISOString().slice(0, 10),
      fiscalYear: String(new Date().getFullYear()),
      marketCap: pickNumber(hl, "MarketCapitalization"),
      enterpriseValue: pickNumber(val, "EnterpriseValue"),
      evToSales: pickNumber(val, "EnterpriseValueRevenue"),
      evToEbitda: pickNumber(val, "EnterpriseValueEbitda"),
      netDebtToEbitda: null,
      currentRatio: null,
      returnOnEquity: pickNumber(hl, "ReturnOnEquityTTM"),
      returnOnAssets: pickNumber(hl, "ReturnOnAssetsTTM"),
      returnOnInvestedCapital: null,
      freeCashFlowYield: null,
      earningsYield: null,
    };
    return { status: "available", data: [metric], source: res.source };
  },

  async getFinancialRatios(symbol) {
    const res = await fetchFundamentals(symbol);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const hl = isRecord(res.data.Highlights) ? res.data.Highlights : {};
    const val = isRecord(res.data.Valuation) ? res.data.Valuation : {};
    const ratio: FinancialRatios = {
      date: new Date().toISOString().slice(0, 10),
      fiscalYear: String(new Date().getFullYear()),
      grossProfitMargin: null,
      operatingProfitMargin: pickNumber(hl, "OperatingMarginTTM"),
      netProfitMargin: pickNumber(hl, "ProfitMargin"),
      priceToEarnings: pickNumber(hl, "PERatio", "TrailingPE"),
      priceToBook: pickNumber(val, "PriceBookMRQ"),
      priceToSales: pickNumber(val, "PriceSalesTTM"),
      debtToEquity: null,
      dividendYield: pickNumber(hl, "DividendYield"),
    };
    return { status: "available", data: [ratio], source: res.source };
  },

  async getCorporateActions(symbol) {
    const eodSym = resolveSymbol(symbol).eodhdSymbol;
    const divPath = `/div/${encodeURIComponent(eodSym)}`;
    const splitPath = `/splits/${encodeURIComponent(eodSym)}`;
    if (!env.EODHD_API_KEY) return missingCredentials(divPath);
    const source = { provider: PROVIDER_NAME, endpoint: publicUrl(divPath, {}), retrievedAt: new Date().toISOString() };
    try {
      const [divData, splitData] = await Promise.all([
        eodhdGet<unknown>(divPath, { from: "2000-01-01" }).catch(() => []),
        eodhdGet<unknown>(splitPath, { from: "2000-01-01" }).catch(() => []),
      ]);
      const dividends = Array.isArray(divData)
        ? divData
            .filter(isRecord)
            .map((d) => ({
              date: pickString(d, "date") ?? "",
              amount: pickNumber(d, "value", "unadjustedValue") ?? NaN,
              currency: pickString(d, "currency"),
            }))
            .filter((d) => d.date !== "" && Number.isFinite(d.amount))
            .sort((a, b) => b.date.localeCompare(a.date))
        : [];
      const splits = Array.isArray(splitData)
        ? splitData
            .filter(isRecord)
            .map((s) => {
              const label = pickString(s, "split") ?? "";
              const [num, den] = label.split("/").map(Number);
              const ratio = Number.isFinite(num) && Number.isFinite(den) && den > 0 ? num / den : NaN;
              return { date: pickString(s, "date") ?? "", ratio, label: label.replace("/", ":") };
            })
            .filter((s) => s.date !== "" && Number.isFinite(s.ratio))
            .sort((a, b) => b.date.localeCompare(a.date))
        : [];
      return { status: "available", data: { dividends, splits }, source };
    } catch (err) {
      return errorToResult(divPath, {}, err);
    }
  },
};
