import { logger } from "../../utils/logger";
import type {
  BalanceSheet,
  CashFlowStatement,
  CompanyProfile,
  CorporateActions,
  DataResult,
  FinancialData,
  FinancialRatios,
  IncomeStatement,
  KeyMetrics,
  MarketRegion,
  PricePoint,
  StatementFrequency,
  StockData,
  StockQuote,
} from "../../types/financial.types";
import { computeDerivedMetrics, computeStockPerformance } from "../financial.service";
import { eodhdProvider } from "./eodhd.provider";
import { fmpProvider } from "./fmp.provider";
import { resolveSymbol, type FinancialDataProvider, type ProviderId } from "./types";
import { yfinanceProvider } from "./yfinance.provider";

/**
 * Multi-provider financial data router.
 *
 * Initial market preference:
 *   - India (IN)        -> primary: yfinance, fallback: EODHD
 *   - USA (US)          -> primary: FMP,      fallback: yfinance
 *   - Other (OTHER)     -> primary: yfinance, fallback: EODHD
 *
 * Fallback occurs per dataset ONLY when the primary provider fails or does not
 * return data. Every returned DataResult carries the exact provider & endpoint
 * that supplied it. Currencies and reporting periods are never mixed.
 */

const PROVIDERS: Record<ProviderId, FinancialDataProvider> = {
  yfinance: yfinanceProvider,
  fmp: fmpProvider,
  eodhd: eodhdProvider,
};

export const MARKET_ROUTING: Record<MarketRegion, [ProviderId, ProviderId]> = {
  IN: ["yfinance", "eodhd"],
  US: ["fmp", "yfinance"],
  OTHER: ["yfinance", "eodhd"],
};

export function getProviderChain(symbol: string): FinancialDataProvider[] {
  const { market } = resolveSymbol(symbol);
  const ids = MARKET_ROUTING[market];
  return ids.map((id) => PROVIDERS[id]);
}

export function getProviderById(id: ProviderId): FinancialDataProvider {
  return PROVIDERS[id];
}

export async function routeDataset<T>(
  symbol: string,
  datasetName: string,
  fetchFn: (provider: FinancialDataProvider) => Promise<DataResult<T>>,
  chain: FinancialDataProvider[] = getProviderChain(symbol),
): Promise<DataResult<T>> {
  let primaryResult: DataResult<T> | null = null;

  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    const result = await fetchFn(provider);
    if (result.status === "available") {
      if (i > 0) {
        logger.info(
          { symbol, dataset: datasetName, fallbackProvider: provider.id, primaryStatus: primaryResult?.status },
          "Dataset served by fallback provider",
        );
      }
      return result;
    }

    if (i === 0) primaryResult = result;
    if (i < chain.length - 1) {
      logger.debug(
        { symbol, dataset: datasetName, failedProvider: provider.id, status: result.status, reason: result.reason },
        "Primary provider unavailable; trying fallback",
      );
    }
  }

  return (
    primaryResult ?? {
      status: "unavailable",
      data: null,
      reason: `No provider could supply ${datasetName} for ${symbol}`,
      source: { provider: "yfinance", endpoint: "", retrievedAt: new Date().toISOString() },
    }
  );
}

/**
 * Ensures we never mix currencies when computing derived metrics across statements.
 * If income statement and balance sheet currencies differ, debt ratios are omitted.
 */
function safeDerivedMetrics(
  income: IncomeStatement[] | null,
  balance: BalanceSheet[] | null,
  cash: CashFlowStatement[] | null,
) {
  const incCurr = income?.[0]?.currency ?? null;
  const balCurr = balance?.[0]?.currency ?? null;
  const cfCurr = cash?.[0]?.currency ?? null;

  const sameBal = !incCurr || !balCurr || incCurr === balCurr;
  const sameCf = !incCurr || !cfCurr || incCurr === cfCurr;

  return computeDerivedMetrics(income, sameBal ? balance : null, sameCf ? cash : null);
}

export function getRoutedCompanyProfile(symbol: string): Promise<DataResult<CompanyProfile>> {
  return routeDataset(symbol, "companyProfile", (p) => p.getCompanyProfile(symbol));
}

export function getRoutedStockQuote(symbol: string): Promise<DataResult<StockQuote>> {
  return routeDataset(symbol, "stockQuote", (p) => p.getStockQuote(symbol));
}

export function getRoutedHistoricalPrices(symbol: string, years = 5): Promise<DataResult<PricePoint[]>> {
  return routeDataset(symbol, "historicalPrices", (p) => p.getHistoricalPrices(symbol, years));
}

export function getRoutedIncomeStatements(
  symbol: string,
  frequency: StatementFrequency = "annual",
  limit?: number,
): Promise<DataResult<IncomeStatement[]>> {
  return routeDataset(symbol, `${frequency}IncomeStatements`, (p) => p.getIncomeStatements(symbol, frequency, limit));
}

export function getRoutedBalanceSheets(
  symbol: string,
  frequency: StatementFrequency = "annual",
  limit?: number,
): Promise<DataResult<BalanceSheet[]>> {
  return routeDataset(symbol, `${frequency}BalanceSheets`, (p) => p.getBalanceSheets(symbol, frequency, limit));
}

export function getRoutedCashFlowStatements(
  symbol: string,
  frequency: StatementFrequency = "annual",
  limit?: number,
): Promise<DataResult<CashFlowStatement[]>> {
  return routeDataset(symbol, `${frequency}CashFlowStatements`, (p) => p.getCashFlowStatements(symbol, frequency, limit));
}

export function getRoutedKeyMetrics(symbol: string): Promise<DataResult<KeyMetrics[]>> {
  return routeDataset(symbol, "keyMetrics", (p) => p.getKeyMetrics(symbol));
}

export function getRoutedFinancialRatios(symbol: string): Promise<DataResult<FinancialRatios[]>> {
  return routeDataset(symbol, "ratios", (p) => p.getFinancialRatios(symbol));
}

export function getRoutedCorporateActions(symbol: string): Promise<DataResult<CorporateActions>> {
  return routeDataset(symbol, "corporateActions", (p) => p.getCorporateActions(symbol));
}

export async function getRoutedFinancialData(symbol: string): Promise<FinancialData> {
  const [
    incomeStatements,
    quarterlyIncomeStatements,
    balanceSheets,
    quarterlyBalanceSheets,
    cashFlowStatements,
    quarterlyCashFlowStatements,
    keyMetrics,
    ratios,
    corporateActions,
  ] = await Promise.all([
    getRoutedIncomeStatements(symbol, "annual", 5),
    getRoutedIncomeStatements(symbol, "quarterly", 8),
    getRoutedBalanceSheets(symbol, "annual", 5),
    getRoutedBalanceSheets(symbol, "quarterly", 8),
    getRoutedCashFlowStatements(symbol, "annual", 5),
    getRoutedCashFlowStatements(symbol, "quarterly", 8),
    getRoutedKeyMetrics(symbol),
    getRoutedFinancialRatios(symbol),
    getRoutedCorporateActions(symbol),
  ]);

  return {
    incomeStatements,
    quarterlyIncomeStatements,
    balanceSheets,
    quarterlyBalanceSheets,
    cashFlowStatements,
    quarterlyCashFlowStatements,
    keyMetrics,
    ratios,
    corporateActions,
    derived: safeDerivedMetrics(incomeStatements.data, balanceSheets.data, cashFlowStatements.data),
  };
}

export async function getRoutedStockData(symbol: string, years = 5): Promise<StockData> {
  const [quote, history] = await Promise.all([getRoutedStockQuote(symbol), getRoutedHistoricalPrices(symbol, years)]);
  return { quote, history, performance: computeStockPerformance(history.data) };
}

