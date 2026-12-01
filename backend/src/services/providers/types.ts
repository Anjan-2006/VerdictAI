import type {
  BalanceSheet,
  CashFlowStatement,
  CompanyProfile,
  CorporateActions,
  DataResult,
  FinancialProviderName,
  FinancialRatios,
  IncomeStatement,
  KeyMetrics,
  MarketRegion,
  PricePoint,
  StatementFrequency,
  StockQuote,
  SymbolResolution,
} from "../../types/financial.types";

export type ProviderId = "yfinance" | "fmp" | "eodhd";

export interface FinancialDataProvider {
  readonly id: ProviderId;
  readonly displayName: FinancialProviderName;
  isConfigured(): boolean;
  supportsMarket(market: MarketRegion): boolean;

  getCompanyProfile(symbol: string): Promise<DataResult<CompanyProfile>>;
  getStockQuote(symbol: string): Promise<DataResult<StockQuote>>;
  getHistoricalPrices(symbol: string, years?: number): Promise<DataResult<PricePoint[]>>;
  getIncomeStatements(symbol: string, frequency: StatementFrequency, limit?: number): Promise<DataResult<IncomeStatement[]>>;
  getBalanceSheets(symbol: string, frequency: StatementFrequency, limit?: number): Promise<DataResult<BalanceSheet[]>>;
  getCashFlowStatements(symbol: string, frequency: StatementFrequency, limit?: number): Promise<DataResult<CashFlowStatement[]>>;
  getKeyMetrics(symbol: string): Promise<DataResult<KeyMetrics[]>>;
  getFinancialRatios(symbol: string): Promise<DataResult<FinancialRatios[]>>;
  getCorporateActions(symbol: string): Promise<DataResult<CorporateActions>>;
}

/**
 * Exchange suffix mapping to identify market region and provider-specific ticker formats.
 *
 * Examples:
 *   RELIANCE.NS -> market: IN, exchange: NSE, yfinance: RELIANCE.NS, eodhd: RELIANCE.NSE
 *   TCS.BO      -> market: IN, exchange: BSE, yfinance: TCS.BO,      eodhd: TCS.BSE
 *   7203.T      -> market: OTHER, exchange: TSE, yfinance: 7203.T,   eodhd: 7203.TSE
 *   NVDA        -> market: US, exchange: US,  yfinance: NVDA,        eodhd: NVDA.US
 */
const SUFFIX_MAP: Record<string, { market: MarketRegion; exchange: string; eodhdSuffix: string }> = {
  NS: { market: "IN", exchange: "NSE", eodhdSuffix: "NSE" },
  NSE: { market: "IN", exchange: "NSE", eodhdSuffix: "NSE" },
  BO: { market: "IN", exchange: "BSE", eodhdSuffix: "BSE" },
  BSE: { market: "IN", exchange: "BSE", eodhdSuffix: "BSE" },
  T: { market: "OTHER", exchange: "TSE", eodhdSuffix: "TSE" },
  TSE: { market: "OTHER", exchange: "TSE", eodhdSuffix: "TSE" },
  L: { market: "OTHER", exchange: "LSE", eodhdSuffix: "LSE" },
  LSE: { market: "OTHER", exchange: "LSE", eodhdSuffix: "LSE" },
  HK: { market: "OTHER", exchange: "HK", eodhdSuffix: "HK" },
  TO: { market: "OTHER", exchange: "TO", eodhdSuffix: "TO" },
  DE: { market: "OTHER", exchange: "XETRA", eodhdSuffix: "XETRA" },
  PA: { market: "OTHER", exchange: "PA", eodhdSuffix: "PA" },
  AX: { market: "OTHER", exchange: "AU", eodhdSuffix: "AU" },
  US: { market: "US", exchange: "US", eodhdSuffix: "US" },
};

const YFINANCE_SUFFIX_OVERRIDE: Record<string, string> = {
  NSE: "NS",
  BSE: "BO",
  TSE: "T",
  LSE: "L",
};

/**
 * Resolves a user-supplied ticker into market region, exchange, and provider-specific symbols.
 * Handles US share classes like BRK.B / BF.B without misinterpreting `.B` as a foreign exchange.
 */
export function resolveSymbol(rawSymbol: string): SymbolResolution {
  const normalized = rawSymbol.trim().toUpperCase();
  const dotIdx = normalized.lastIndexOf(".");

  if (dotIdx > 0) {
    const base = normalized.slice(0, dotIdx);
    const suffix = normalized.slice(dotIdx + 1);
    const mapped = SUFFIX_MAP[suffix];
    if (mapped) {
      const yfSuffix = YFINANCE_SUFFIX_OVERRIDE[suffix] ?? suffix;
      const yfinanceSymbol = mapped.market === "US" ? base : `${base}.${yfSuffix}`;
      const fmpSymbol = mapped.market === "US" ? base : `${base}.${yfSuffix}`;
      const eodhdSymbol = `${base}.${mapped.eodhdSuffix}`;
      return {
        rawSymbol,
        normalizedSymbol: normalized,
        market: mapped.market,
        exchange: mapped.exchange,
        yfinanceSymbol,
        fmpSymbol,
        eodhdSymbol,
      };
    }
    // US share classes like BRK.B -> yfinance uses BRK-B, EODHD uses BRK-B.US, FMP uses BRK-B
    if (/^[A-Z]$/.test(suffix)) {
      const dashForm = `${base}-${suffix}`;
      return {
        rawSymbol,
        normalizedSymbol: normalized,
        market: "US",
        exchange: "US",
        yfinanceSymbol: dashForm,
        fmpSymbol: dashForm,
        eodhdSymbol: `${dashForm}.US`,
      };
    }
  }

  // Default: bare ticker is treated as US equity
  return {
    rawSymbol,
    normalizedSymbol: normalized,
    market: "US",
    exchange: "US",
    yfinanceSymbol: normalized,
    fmpSymbol: normalized,
    eodhdSymbol: `${normalized}.US`,
  };
}

