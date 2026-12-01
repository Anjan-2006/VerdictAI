import { AppError, ProviderError } from "../utils/errors";
import type { CompanyProfile, DataResult, DataStatus, ResearchContext, SourceReference, StockData, StockQuote, StockPerformance } from "../types/financial.types";
import { computeStockPerformance } from "./financial.service";
import {
  getRoutedCompanyProfile,
  getRoutedFinancialData,
  getRoutedHistoricalPrices,
  getRoutedStockData,
  getRoutedStockQuote,
} from "./providers/provider.router";
import { gatherCompanyResearch } from "./news.service";
import { recoverMissingFinancialData } from "./recovery/recovery.service";

/**
 * Company research service: combines multi-provider financial data (yfinance / FMP / EODHD)
 * and Tavily research into a single ResearchContext handed to the agents.
 * Contains only retrieved data and deterministic calculations - no LLM output.
 */

/** Verifies the ticker exists via the routed financial provider and returns its profile. */
export async function resolveCompany(symbol: string): Promise<DataResult<CompanyProfile>> {
  const profile = await getRoutedCompanyProfile(symbol);
  if (profile.status === "available") return profile;
  if (profile.status === "unavailable") {
    throw AppError.notFound(`No company profile found for symbol "${symbol}". ${profile.reason ?? ""}`.trim());
  }
  throw AppError.upstream(`Could not retrieve company profile for "${symbol}": ${profile.reason ?? "unknown error"}`);
}

const FINANCIAL_SOURCE_TITLES: Array<[string, string]> = [
  ["companyProfile", "Company profile"],
  ["quote", "Latest stock quote"],
  ["priceHistory", "Historical daily prices"],
  ["incomeStatements", "Annual income statements"],
  ["quarterlyIncomeStatements", "Quarterly income statements"],
  ["balanceSheets", "Annual balance sheets"],
  ["quarterlyBalanceSheets", "Quarterly balance sheets"],
  ["cashFlowStatements", "Annual cash flow statements"],
  ["quarterlyCashFlowStatements", "Quarterly cash flow statements"],
  ["keyMetrics", "Key financial metrics"],
  ["ratios", "Financial ratios"],
  ["corporateActions", "Dividends and stock splits"],
];

export async function buildResearchContext(
  symbol: string,
  researchQuestion: string,
  existingProfile?: DataResult<CompanyProfile>,
): Promise<ResearchContext> {
  const companyProfile = existingProfile ?? (await resolveCompany(symbol));
  const name = companyProfile.data?.companyName ?? symbol;
  const warnings: string[] = [];

  const [financialData, stockData, webResearch] = await Promise.all([
    getRoutedFinancialData(symbol),
    getRoutedStockData(symbol),
    gatherCompanyResearch(symbol, name, researchQuestion, companyProfile.data?.industry).catch((err: unknown) => {
      // Web research failure should not kill the whole report - except for misconfiguration.
      if (err instanceof ProviderError && err.kind === "auth") throw err;
      warnings.push(`Web research failed: ${err instanceof Error ? err.message : String(err)}`);
      return { queries: [], results: [], retrievedAt: new Date().toISOString() };
    }),
  ]);

  // Trigger Financial Data Recovery Layer ONLY when structured providers missed required metrics
  try {
    const recovery = await recoverMissingFinancialData(symbol, companyProfile.data, financialData);
    financialData.recoveredData = recovery;
  } catch (err) {
    warnings.push(`Financial data recovery failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  const datasets: Record<string, DataResult<unknown> | undefined> = {
    companyProfile,
    quote: stockData.quote,
    priceHistory: stockData.history,
    incomeStatements: financialData.incomeStatements,
    quarterlyIncomeStatements: financialData.quarterlyIncomeStatements,
    balanceSheets: financialData.balanceSheets,
    quarterlyBalanceSheets: financialData.quarterlyBalanceSheets,
    cashFlowStatements: financialData.cashFlowStatements,
    quarterlyCashFlowStatements: financialData.quarterlyCashFlowStatements,
    keyMetrics: financialData.keyMetrics,
    ratios: financialData.ratios,
    corporateActions: financialData.corporateActions,
  };

  const dataAvailability: Record<string, DataStatus> = {};
  for (const [key, ds] of Object.entries(datasets)) {
    if (!ds) continue;
    dataAvailability[key] = ds.status;
    if (ds.status !== "available") warnings.push(`${key}: ${ds.status.toUpperCase()} - ${ds.reason ?? "no reason given"}`);
  }
  dataAvailability.webResearch = webResearch.results.length ? "available" : "unavailable";
  if (!webResearch.results.length) warnings.push("webResearch: no web results were retrieved");

  // Citation registry: F* for retrieved financial datasets, S* for web results.
  const sources: SourceReference[] = [];
  let f = 1;
  for (const [key, title] of FINANCIAL_SOURCE_TITLES) {
    const ds = datasets[key];
    if (!ds || ds.status !== "available") continue;
    sources.push({
      id: `F${f++}`,
      type: "financial_data",
      title: `${title} - ${symbol}`,
      url: ds.source.endpoint,
      provider: ds.source.provider,
      publishedDate: null,
      retrievedAt: ds.source.retrievedAt,
    });
  }
  // Register unique verified financial recovery sources as F* financial_data citations
  const seenRecoveryUrls = new Set<string>();
  for (const rm of financialData.recoveredData?.recoveredMetrics ?? []) {
    if (seenRecoveryUrls.has(rm.sourceUrl)) continue;
    seenRecoveryUrls.add(rm.sourceUrl);
    sources.push({
      id: `F${f++}`,
      type: "financial_data",
      title: `${rm.sourceTitle} [${rm.provenance}]`,
      url: rm.sourceUrl,
      provider: `Tavily (${rm.sourceTier})`,
      publishedDate: null,
      retrievedAt: rm.retrievedAt,
    });
  }
  for (const r of webResearch.results) {
    sources.push({ id: r.id, type: "web", title: r.title, url: r.url, provider: "Tavily", publishedDate: r.publishedDate, retrievedAt: webResearch.retrievedAt });
  }

  return { symbol, researchQuestion, companyProfile, financialData, stockData, webResearch, sources, dataAvailability, warnings };
}

export interface MarketOverview {
  symbol: string;
  profile: CompanyProfile;
  quote: DataResult<StockQuote>;
  performance: StockPerformance | null;
  priceHistoryStatus: StockData["history"]["status"];
  retrievedAt: string;
}

/** Lightweight snapshot used by GET /api/market/:symbol (cached). */
export async function getMarketOverview(symbol: string): Promise<MarketOverview> {
  const profile = await resolveCompany(symbol);
  const [quote, history] = await Promise.all([getRoutedStockQuote(symbol), getRoutedHistoricalPrices(symbol, 1)]);
  return {
    symbol,
    profile: profile.data as CompanyProfile,
    quote,
    performance: computeStockPerformance(history.data),
    priceHistoryStatus: history.status,
    retrievedAt: new Date().toISOString(),
  };
}

