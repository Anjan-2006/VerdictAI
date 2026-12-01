import { env } from "../../config/env";
import type { CorporateActions, DataResult, MarketRegion, StatementFrequency } from "../../types/financial.types";
import { logger } from "../../utils/logger";
import {
  FMP_BASE_URL,
  getBalanceSheets,
  getCashFlowStatements,
  getCompanyProfile,
  getFinancialRatios,
  getFullHistoricalPrices,
  getHistoricalPrices,
  getIncomeStatements,
  getKeyMetrics,
  getStockQuote,
} from "../financial.service";
import { resolveSymbol, type FinancialDataProvider } from "./types";

/**
 * Financial Modeling Prep (FMP) provider adapter.
 * Retains the existing documented `/stable/*` implementation in `financial.service.ts`
 * and exposes it through the common `FinancialDataProvider` interface.
 *
 * Free-tier awareness (`FMP_PLAN=free`):
 *   - Caps annual statement requests to 5 periods.
 *   - Skips quarterly statement requests (known HTTP 402 restriction on free plan)
 *     so the router immediately falls back to `yfinance` without wasting quota.
 *   - Remembers endpoints that return `subscription_restricted` in this process to
 *     avoid hammering restricted endpoints repeatedly.
 */

const FMP_FREE_MAX_PERIODS = 5;
const restrictedEndpointKeys = new Set<string>();

function restrictedResult<T>(endpoint: string, reason: string): DataResult<T> {
  return {
    status: "subscription_restricted",
    data: null,
    reason,
    source: {
      provider: "Financial Modeling Prep",
      endpoint: `${FMP_BASE_URL}${endpoint}`,
      retrievedAt: new Date().toISOString(),
    },
  };
}

async function trackRestriction<T>(key: string, endpoint: string, fn: () => Promise<DataResult<T>>): Promise<DataResult<T>> {
  if (restrictedEndpointKeys.has(key)) {
    return restrictedResult(endpoint, `Skipped previously subscription-restricted FMP endpoint (${key})`);
  }
  const res = await fn();
  if (res.status === "subscription_restricted") {
    restrictedEndpointKeys.add(key);
    logger.info({ endpoint, key }, "Marked FMP endpoint as subscription-restricted for this session");
  }
  return res;
}

function effectiveLimit(frequency: StatementFrequency, requested?: number): number {
  const defaultLimit = frequency === "annual" ? 5 : 8;
  const target = requested ?? defaultLimit;
  return env.FMP_PLAN === "free" ? Math.min(target, FMP_FREE_MAX_PERIODS) : target;
}

export function resetFmpRestrictionCache(): void {
  restrictedEndpointKeys.clear();
}

export const fmpProvider: FinancialDataProvider = {
  id: "fmp",
  displayName: "Financial Modeling Prep",

  isConfigured() {
    return Boolean(env.FMP_API_KEY);
  },

  supportsMarket(market: MarketRegion) {
    // FMP focuses on US stocks initially; non-US symbols are handled via yfinance/EODHD.
    return market === "US";
  },

  getCompanyProfile(symbol) {
    return getCompanyProfile(resolveSymbol(symbol).fmpSymbol);
  },

  getStockQuote(symbol) {
    return getStockQuote(resolveSymbol(symbol).fmpSymbol);
  },

  async getHistoricalPrices(symbol, years = 5) {
    const fmpSym = resolveSymbol(symbol).fmpSymbol;
    const days = Math.round(years * 365.25);
    // Prefer full OHLCV; fall back to light EOD if full is unavailable on the current plan.
    const full = await trackRestriction("historical-price-eod/full", `/historical-price-eod/full?symbol=${fmpSym}`, () =>
      getFullHistoricalPrices(fmpSym, days),
    );
    if (full.status === "available") return full;
    const light = await getHistoricalPrices(fmpSym, days);
    return light.status === "available" ? light : full;
  },

  async getIncomeStatements(symbol, frequency, limit) {
    const fmpSym = resolveSymbol(symbol).fmpSymbol;
    if (frequency === "quarterly" && env.FMP_PLAN === "free") {
      return restrictedResult(
        `/income-statement?symbol=${fmpSym}&period=quarter`,
        "Quarterly statements require a paid FMP plan (FMP_PLAN=free); falling back to yfinance",
      );
    }
    const period = frequency === "quarterly" ? "quarter" : "annual";
    return trackRestriction(`income-statement:${period}`, `/income-statement?symbol=${fmpSym}&period=${period}`, () =>
      getIncomeStatements(fmpSym, period, effectiveLimit(frequency, limit)),
    );
  },

  async getBalanceSheets(symbol, frequency, limit) {
    const fmpSym = resolveSymbol(symbol).fmpSymbol;
    if (frequency === "quarterly" && env.FMP_PLAN === "free") {
      return restrictedResult(
        `/balance-sheet-statement?symbol=${fmpSym}&period=quarter`,
        "Quarterly balance sheets require a paid FMP plan (FMP_PLAN=free); falling back to yfinance",
      );
    }
    const period = frequency === "quarterly" ? "quarter" : "annual";
    return trackRestriction(`balance-sheet-statement:${period}`, `/balance-sheet-statement?symbol=${fmpSym}&period=${period}`, () =>
      getBalanceSheets(fmpSym, period, effectiveLimit(frequency, limit)),
    );
  },

  async getCashFlowStatements(symbol, frequency, limit) {
    const fmpSym = resolveSymbol(symbol).fmpSymbol;
    if (frequency === "quarterly" && env.FMP_PLAN === "free") {
      return restrictedResult(
        `/cash-flow-statement?symbol=${fmpSym}&period=quarter`,
        "Quarterly cash flow statements require a paid FMP plan (FMP_PLAN=free); falling back to yfinance",
      );
    }
    const period = frequency === "quarterly" ? "quarter" : "annual";
    return trackRestriction(`cash-flow-statement:${period}`, `/cash-flow-statement?symbol=${fmpSym}&period=${period}`, () =>
      getCashFlowStatements(fmpSym, period, effectiveLimit(frequency, limit)),
    );
  },

  getKeyMetrics(symbol) {
    return getKeyMetrics(resolveSymbol(symbol).fmpSymbol);
  },

  getFinancialRatios(symbol) {
    return getFinancialRatios(resolveSymbol(symbol).fmpSymbol);
  },

  async getCorporateActions(symbol): Promise<DataResult<CorporateActions>> {
    const fmpSym = resolveSymbol(symbol).fmpSymbol;
    return {
      status: env.FMP_API_KEY ? "unavailable" : "missing_credentials",
      data: null,
      reason: env.FMP_API_KEY
        ? "Dividends/splits are served via yfinance or EODHD fallback"
        : "FMP_API_KEY is not configured",
      source: {
        provider: "Financial Modeling Prep",
        endpoint: `${FMP_BASE_URL}/dividends?symbol=${encodeURIComponent(fmpSym)}`,
        retrievedAt: new Date().toISOString(),
      },
    };
  },
};
