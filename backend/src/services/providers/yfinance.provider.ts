import { env } from "../../config/env";
import { TtlCache } from "../../utils/cache";
import { ProviderError } from "../../utils/errors";
import { createHttpClient, requestWithRetry } from "../../utils/http";
import { logger } from "../../utils/logger";
import type {
  BalanceSheet,
  CashFlowStatement,
  CompanyProfile,
  CorporateActions,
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
 * Node.js HTTP adapter for the local Python FastAPI `yfinance-service`.
 * Supports Indian (NSE/BSE), US, and international tickers.
 */

const PROVIDER_NAME = "yfinance" as const;
const client = createHttpClient(env.YFINANCE_SERVICE_URL);
const cache = new TtlCache<unknown>(10 * 60 * 1000);

// Concurrency limiter (max 4 in-flight HTTP calls to yfinance-service)
let active = 0;
const queue: Array<() => void> = [];
async function withConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 4) await new Promise<void>((resolve) => queue.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    queue.shift()?.();
  }
}

interface YfProfileBundle {
  symbol: string;
  profile: CompanyProfile;
  quote: StockQuote;
  ratios: FinancialRatios;
  keyMetrics: KeyMetrics;
  retrievedAt: string;
}

interface YfHistoryResponse {
  symbol: string;
  points: PricePoint[];
  retrievedAt: string;
}

interface YfStatementsResponse {
  symbol: string;
  frequency: StatementFrequency;
  incomeStatements: IncomeStatement[];
  balanceSheets: BalanceSheet[];
  cashFlowStatements: CashFlowStatement[];
  retrievedAt: string;
}

interface YfActionsResponse {
  symbol: string;
  dividends: CorporateActions["dividends"];
  splits: CorporateActions["splits"];
  retrievedAt: string;
}

function disabledResult<T>(endpoint: string): DataResult<T> {
  return {
    status: "unavailable",
    data: null,
    reason: "yfinance provider is disabled (YFINANCE_ENABLED=false)",
    source: { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: new Date().toISOString() },
  };
}

async function yfGet<T>(path: string, params?: Record<string, string>): Promise<T> {
  const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
  const cacheKey = `${path}${qs}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached as T;

  const data = await withConcurrency(() =>
    requestWithRetry<T>("yfinance", client, { method: "GET", url: path, params }, 2),
  );
  cache.set(cacheKey, data);
  return data;
}

function errorToResult<T>(endpoint: string, err: unknown): DataResult<T> {
  const source = { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: new Date().toISOString() };
  const reason = err instanceof Error ? err.message : String(err);
  if (err instanceof ProviderError) {
    if (err.kind === "rate_limit") {
      return { status: "rate_limited", data: null, reason, source };
    }
    if (err.kind === "not_found") {
      return { status: "unavailable", data: null, reason, source };
    }
  }
  logger.warn({ provider: PROVIDER_NAME, endpoint, reason }, "yfinance request failed");
  return { status: "error", data: null, reason, source };
}

function yearsToPeriod(years: number): string {
  if (years <= 1) return "1y";
  if (years <= 2) return "2y";
  if (years <= 5) return "5y";
  return "10y";
}

async function fetchProfileBundle(symbol: string): Promise<DataResult<YfProfileBundle>> {
  const yfSym = resolveSymbol(symbol).yfinanceSymbol;
  const endpoint = `/api/v1/profile/${encodeURIComponent(yfSym)}`;
  if (!env.YFINANCE_ENABLED) return disabledResult(endpoint);
  try {
    const bundle = await yfGet<YfProfileBundle>(endpoint);
    return {
      status: "available",
      data: bundle,
      source: { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: bundle.retrievedAt ?? new Date().toISOString() },
    };
  } catch (err) {
    return errorToResult(endpoint, err);
  }
}

async function fetchStatementsBundle(symbol: string, frequency: StatementFrequency): Promise<DataResult<YfStatementsResponse>> {
  const yfSym = resolveSymbol(symbol).yfinanceSymbol;
  const endpoint = `/api/v1/statements/${encodeURIComponent(yfSym)}?frequency=${frequency}`;
  if (!env.YFINANCE_ENABLED) return disabledResult(endpoint);
  try {
    const bundle = await yfGet<YfStatementsResponse>(`/api/v1/statements/${encodeURIComponent(yfSym)}`, { frequency });
    return {
      status: "available",
      data: bundle,
      source: { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: bundle.retrievedAt ?? new Date().toISOString() },
    };
  } catch (err) {
    return errorToResult(endpoint, err);
  }
}

export const yfinanceProvider: FinancialDataProvider = {
  id: "yfinance",
  displayName: PROVIDER_NAME,

  isConfigured() {
    return env.YFINANCE_ENABLED;
  },

  supportsMarket(_market: MarketRegion) {
    return true;
  },

  async getCompanyProfile(symbol) {
    const res = await fetchProfileBundle(symbol);
    if (res.status !== "available" || !res.data?.profile) {
      return { status: res.status, data: null, reason: res.reason, source: res.source };
    }
    return { status: "available", data: { ...res.data.profile, symbol: symbol.toUpperCase() }, source: res.source };
  },

  async getStockQuote(symbol) {
    const res = await fetchProfileBundle(symbol);
    if (res.status !== "available" || !res.data?.quote || res.data.quote.price == null) {
      return {
        status: res.status === "available" ? "unavailable" : res.status,
        data: null,
        reason: res.reason ?? "Quote price unavailable in yfinance",
        source: res.source,
      };
    }
    return { status: "available", data: { ...res.data.quote, symbol: symbol.toUpperCase() }, source: res.source };
  },

  async getHistoricalPrices(symbol, years = 5) {
    const yfSym = resolveSymbol(symbol).yfinanceSymbol;
    const period = yearsToPeriod(years);
    const endpoint = `/api/v1/history/${encodeURIComponent(yfSym)}?period=${period}&interval=1d`;
    if (!env.YFINANCE_ENABLED) return disabledResult(endpoint);
    try {
      const res = await yfGet<YfHistoryResponse>(`/api/v1/history/${encodeURIComponent(yfSym)}`, { period, interval: "1d" });
      const source = { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: res.retrievedAt ?? new Date().toISOString() };
      if (!res.points?.length) {
        return { status: "unavailable", data: null, reason: "yfinance returned no historical prices", source };
      }
      return { status: "available", data: res.points, source };
    } catch (err) {
      return errorToResult(endpoint, err);
    }
  },

  async getIncomeStatements(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchStatementsBundle(symbol, frequency);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const rows = res.data.incomeStatements.slice(0, limit);
    if (!rows.length) return { status: "unavailable", data: null, reason: `yfinance returned no ${frequency} income statements`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getBalanceSheets(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchStatementsBundle(symbol, frequency);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const rows = res.data.balanceSheets.slice(0, limit);
    if (!rows.length) return { status: "unavailable", data: null, reason: `yfinance returned no ${frequency} balance sheets`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getCashFlowStatements(symbol, frequency, limit = frequency === "annual" ? 5 : 8) {
    const res = await fetchStatementsBundle(symbol, frequency);
    if (res.status !== "available" || !res.data) return { status: res.status, data: null, reason: res.reason, source: res.source };
    const rows = res.data.cashFlowStatements.slice(0, limit);
    if (!rows.length) return { status: "unavailable", data: null, reason: `yfinance returned no ${frequency} cash flow statements`, source: res.source };
    return { status: "available", data: rows, source: res.source };
  },

  async getKeyMetrics(symbol) {
    const res = await fetchProfileBundle(symbol);
    if (res.status !== "available" || !res.data?.keyMetrics) {
      return { status: res.status, data: null, reason: res.reason, source: res.source };
    }
    return { status: "available", data: [res.data.keyMetrics], source: res.source };
  },

  async getFinancialRatios(symbol) {
    const res = await fetchProfileBundle(symbol);
    if (res.status !== "available" || !res.data?.ratios) {
      return { status: res.status, data: null, reason: res.reason, source: res.source };
    }
    return { status: "available", data: [res.data.ratios], source: res.source };
  },

  async getCorporateActions(symbol) {
    const yfSym = resolveSymbol(symbol).yfinanceSymbol;
    const endpoint = `/api/v1/actions/${encodeURIComponent(yfSym)}`;
    if (!env.YFINANCE_ENABLED) return disabledResult(endpoint);
    try {
      const res = await yfGet<YfActionsResponse>(endpoint);
      const source = { provider: PROVIDER_NAME, endpoint: `${env.YFINANCE_SERVICE_URL}${endpoint}`, retrievedAt: res.retrievedAt ?? new Date().toISOString() };
      return {
        status: "available",
        data: { dividends: res.dividends ?? [], splits: res.splits ?? [] },
        source,
      };
    } catch (err) {
      return errorToResult(endpoint, err);
    }
  },
};

