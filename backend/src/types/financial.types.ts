/**
 * Normalized data structures shared across services, agents and the graph.
 *
 * Convention: every numeric value is `number | null`. `null` means the provider
 * did not return the value (UNAVAILABLE) - values are never estimated or invented.
 */

export type DataStatus =
  | "available"
  | "unavailable"
  | "error"
  | "missing_credentials"
  | "subscription_restricted"
  | "rate_limited";

export type FinancialProviderName = "Financial Modeling Prep" | "yfinance" | "EODHD";

export interface DataSourceMeta {
  provider: FinancialProviderName | "Tavily" | "Computed";
  endpoint: string;
  retrievedAt: string;
}

export type MarketRegion = "IN" | "US" | "OTHER";

export interface SymbolResolution {
  rawSymbol: string;
  normalizedSymbol: string;
  market: MarketRegion;
  exchange: string;
  yfinanceSymbol: string;
  fmpSymbol: string;
  eodhdSymbol: string;
}

/** Wrapper that records whether a dataset was retrieved and why not. */
export interface DataResult<T> {
  status: DataStatus;
  data: T | null;
  reason?: string;
  source: DataSourceMeta;
}

export interface CompanyProfile {
  symbol: string;
  companyName: string | null;
  exchange: string | null;
  currency: string | null;
  sector: string | null;
  industry: string | null;
  country: string | null;
  ceo: string | null;
  website: string | null;
  description: string | null;
  fullTimeEmployees: number | null;
  ipoDate: string | null;
  marketCap: number | null;
  beta: number | null;
  image: string | null;
  isEtf: boolean | null;
  isActivelyTrading: boolean | null;
}

export interface StockQuote {
  symbol: string;
  name: string | null;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  previousClose: number | null;
  dayLow: number | null;
  dayHigh: number | null;
  yearLow: number | null;
  yearHigh: number | null;
  volume: number | null;
  marketCap: number | null;
  priceAvg50: number | null;
  priceAvg200: number | null;
  timestamp: string | null;
}

export interface PricePoint {
  date: string;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close: number;
  adjClose?: number | null;
  volume: number | null;
  currency?: string | null;
}

export interface DividendEvent {
  date: string;
  amount: number;
  currency: string | null;
}

export interface StockSplitEvent {
  date: string;
  ratio: number;
  label: string;
}

export interface CorporateActions {
  dividends: DividendEvent[];
  splits: StockSplitEvent[];
}

export type StatementFrequency = "annual" | "quarterly";

export interface StatementBase {
  date: string | null;
  fiscalYear: string | null;
  period: string | null;
  frequency?: StatementFrequency;
  currency: string | null;
  units?: "absolute";
}

export interface IncomeStatement extends StatementBase {
  revenue: number | null;
  costOfRevenue: number | null;
  grossProfit: number | null;
  researchAndDevelopment: number | null;
  operatingExpenses: number | null;
  operatingIncome: number | null;
  ebitda: number | null;
  interestExpense: number | null;
  netIncome: number | null;
  eps: number | null;
  epsDiluted: number | null;
}

export interface BalanceSheet extends StatementBase {
  cashAndEquivalents: number | null;
  cashAndShortTermInvestments: number | null;
  totalCurrentAssets: number | null;
  totalCurrentLiabilities: number | null;
  totalAssets: number | null;
  totalLiabilities: number | null;
  totalEquity: number | null;
  shortTermDebt: number | null;
  longTermDebt: number | null;
  totalDebt: number | null;
  netDebt: number | null;
}

export interface CashFlowStatement extends StatementBase {
  operatingCashFlow: number | null;
  investingCashFlow?: number | null;
  financingCashFlow?: number | null;
  capitalExpenditure: number | null;
  freeCashFlow: number | null;
  dividendsPaid: number | null;
  stockRepurchased: number | null;
  stockBasedCompensation: number | null;
}

export type CashFlowMetricKey =
  | "operatingCashFlow"
  | "investingCashFlow"
  | "financingCashFlow"
  | "capitalExpenditure"
  | "freeCashFlow";

export type DataProvenance = "primary_api" | "tavily_verified" | "estimated" | "unavailable";

export type RecoveryValidationStatus =
  | "verified_multi_source"
  | "verified_official_source"
  | "unverified_single_source"
  | "rejected";

export type ReportingFrequency = "annual" | "quarterly" | "half_year" | "nine_month";

export type ConsolidationBasis = "consolidated" | "standalone" | "unknown";

export type MonetaryUnit = "absolute" | "thousand" | "lakh" | "million" | "crore" | "billion";

export type SourceTrustTier = "official_ir" | "exchange_filing" | "trusted_financial" | "other";

export interface RecoveredMetric {
  metric: CashFlowMetricKey;
  originalValue: number;
  normalizedValue: number;
  originalUnit: MonetaryUnit;
  currency: string;
  reportingPeriod: string;
  frequency: ReportingFrequency;
  isCumulative: boolean;
  consolidationBasis: ConsolidationBasis;
  sourceUrl: string;
  sourceTitle: string;
  sourceTier: SourceTrustTier;
  crossVerifiedBy?: Array<{
    sourceUrl: string;
    sourceTitle: string;
    originalValue: number;
    originalUnit: MonetaryUnit;
  }>;
  retrievedAt: string;
  provenance: "tavily_verified" | "estimated";
  validationStatus: RecoveryValidationStatus;
  notes?: string;
}

export interface MissingFinancialItem {
  dataset: string;
  frequency: "annual" | "quarterly";
  metrics: CashFlowMetricKey[];
}

export interface RecoveryReport {
  triggered: boolean;
  missingDetected: MissingFinancialItem[];
  queriesExecuted: string[];
  recoveredMetrics: RecoveredMetric[];
  rejectedCandidates: Array<{
    metric: string;
    reason: string;
    sourceUrl: string;
  }>;
  retrievedAt: string;
}

export interface KeyMetrics {
  date: string | null;
  fiscalYear: string | null;
  marketCap: number | null;
  enterpriseValue: number | null;
  evToSales: number | null;
  evToEbitda: number | null;
  netDebtToEbitda: number | null;
  currentRatio: number | null;
  returnOnEquity: number | null;
  returnOnAssets: number | null;
  returnOnInvestedCapital: number | null;
  freeCashFlowYield: number | null;
  earningsYield: number | null;
}

export interface FinancialRatios {
  date: string | null;
  fiscalYear: string | null;
  grossProfitMargin: number | null;
  operatingProfitMargin: number | null;
  netProfitMargin: number | null;
  priceToEarnings: number | null;
  priceToBook: number | null;
  priceToSales: number | null;
  debtToEquity: number | null;
  dividendYield: number | null;
}

/**
 * Metrics calculated deterministically from the retrieved statements (latest fiscal year).
 * These are arithmetic on provider data - not estimates.
 */
export interface DerivedFinancialMetrics {
  latestFiscalYear: string | null;
  revenueGrowthYoY: number | null;
  revenueCagr: number | null;
  revenueCagrYears: number | null;
  netIncomeGrowthYoY: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  freeCashFlowMargin: number | null;
  debtToEquity: number | null;
  netDebt: number | null;
  currentRatio: number | null;
}

export interface FinancialData {
  incomeStatements: DataResult<IncomeStatement[]>;
  quarterlyIncomeStatements?: DataResult<IncomeStatement[]>;
  balanceSheets: DataResult<BalanceSheet[]>;
  quarterlyBalanceSheets?: DataResult<BalanceSheet[]>;
  cashFlowStatements: DataResult<CashFlowStatement[]>;
  quarterlyCashFlowStatements?: DataResult<CashFlowStatement[]>;
  keyMetrics: DataResult<KeyMetrics[]>;
  ratios: DataResult<FinancialRatios[]>;
  corporateActions?: DataResult<CorporateActions>;
  recoveredData?: RecoveryReport;
  derived: DerivedFinancialMetrics;
}

export interface StockPerformance {
  asOf: string;
  lastClose: number;
  return1M: number | null;
  return3M: number | null;
  return6M: number | null;
  return1Y: number | null;
  high52w: number | null;
  low52w: number | null;
  distanceFrom52wHigh: number | null;
  annualizedVolatility: number | null;
  maxDrawdown1Y: number | null;
  observations: number;
}

export interface StockData {
  quote: DataResult<StockQuote>;
  history: DataResult<PricePoint[]>;
  performance: StockPerformance | null;
}

export type SearchCategory = "news" | "earnings" | "industry" | "competitors" | "question";

export interface WebSearchResult {
  /** Stable citation id (e.g. "S3"), assigned by the company research service. */
  id: string;
  title: string;
  url: string;
  snippet: string;
  publishedDate: string | null;
  score: number | null;
  category: SearchCategory;
  query: string;
}

export interface WebSearchQueryLog {
  category: SearchCategory;
  query: string;
  status: "ok" | "error";
  resultCount: number;
  error?: string;
}

export interface WebResearch {
  queries: WebSearchQueryLog[];
  results: WebSearchResult[];
  retrievedAt: string;
}

/** A citable source. Agents reference sources only by `id`. */
export interface SourceReference {
  id: string;
  type: "financial_data" | "web";
  title: string;
  url: string;
  provider: string;
  publishedDate: string | null;
  retrievedAt: string;
}

export interface ResearchContext {
  symbol: string;
  researchQuestion: string;
  companyProfile: DataResult<CompanyProfile>;
  financialData: FinancialData;
  stockData: StockData;
  webResearch: WebResearch;
  sources: SourceReference[];
  dataAvailability: Record<string, DataStatus>;
  warnings: string[];
}

