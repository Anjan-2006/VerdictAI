import type {
  ConsolidationBasis,
  MonetaryUnit,
  ReportingFrequency,
  SourceTrustTier,
} from "../../types/financial.types";

/**
 * Pure, deterministic parsers for financial units, currencies, reporting periods,
 * consolidation basis, and source trust tiers.
 *
 * Financial rigor rules:
 *  - Never silently mix currencies or units.
 *  - Explicitly flag cumulative periods (half-year / nine-month) so they are
 *    never mistaken for single-quarter values.
 *  - Explicitly distinguish consolidated vs. standalone statements.
 */

const UNIT_MULTIPLIERS: Record<MonetaryUnit, number> = {
  absolute: 1,
  thousand: 1e3,
  lakh: 1e5,
  million: 1e6,
  crore: 1e7,
  billion: 1e9,
};

/** Converts a reported numeric value in `unit` to absolute currency units. */
export function normalizeUnitToAbsolute(value: number, unit: MonetaryUnit): number {
  if (!Number.isFinite(value)) throw new Error(`Invalid numeric value: ${value}`);
  return Math.round(value * UNIT_MULTIPLIERS[unit] * 100) / 100;
}

/** Detects currency code and monetary unit scale from a financial table header or snippet. */
export function detectUnitAndCurrency(
  text: string,
  fallbackCurrency: string | null = null,
): { currency: string | null; unit: MonetaryUnit } {
  const sample = text.slice(0, 4000);

  // Currency detection
  let currency: string | null = fallbackCurrency;
  if (/(?:₹|rs\.?|inr|indian\s+rupees?)/i.test(sample)) currency = "INR";
  else if (/(?:\$|usd|us\s+dollars?)/i.test(sample)) currency = "USD";
  else if (/(?:¥|jpy|japanese\s+yen)/i.test(sample)) currency = "JPY";
  else if (/(?:€|eur|euros?)/i.test(sample)) currency = "EUR";
  else if (/(?:£|gbp|pounds?)/i.test(sample)) currency = "GBP";

  // Unit scale detection (check larger/more specific Indian & international scales first)
  let unit: MonetaryUnit = "absolute";
  if (/\b(?:in\s+)?(?:₹|rs\.?|inr)?\s*crores?\b|\bcr\.?\b/i.test(sample)) unit = "crore";
  else if (/\b(?:in\s+)?(?:₹|rs\.?|inr)?\s*lakhs?\b|\blacs?\b/i.test(sample)) unit = "lakh";
  else if (/\b(?:in\s+)?(?:\$|usd|inr|₹)?\s*billions?\b|\bbn\b/i.test(sample)) unit = "billion";
  else if (/\b(?:in\s+)?(?:\$|usd|inr|₹)?\s*millions?\b|\bmn\b/i.test(sample)) unit = "million";
  else if (/\b(?:in\s+)?thousands?\b/i.test(sample)) unit = "thousand";

  return { currency, unit };
}

/**
 * Classifies reporting frequency and whether the reported cash flow period is cumulative.
 * Critically: Indian listed companies (SEBI LODR Reg. 33) report cash flows on a
 * Half-Year (6 months ended) and Full-Year (12 months ended) basis — NEVER treat
 * 6-month cumulative figures as a single quarter!
 */
export function classifyFrequencyAndCumulative(text: string): {
  frequency: ReportingFrequency;
  isCumulative: boolean;
  periodLabel: string;
} {
  const lower = text.toLowerCase();

  // Extract explicit "ended <date>" or "FY20XX" / "H1 FY26" / "Q2 FY26" label if present
  const fyMatch = text.match(/\b((?:H[12]|Q[1-4])\s*FY\s*20\d{2}|(?:H[12]|Q[1-4])\s*FY\d{2}|FY\s*20\d{2}|FY\d{2})\b/i);
  const endedMatch = text.match(/(?:ended|ending)\s+([A-Za-z]+\s+\d{1,2},?\s+20\d{2}|\d{1,2}\s+[A-Za-z]+\s+20\d{2}|\d{4}-\d{2}-\d{2})/i);
  const suffix = endedMatch ? ` (ended ${endedMatch[1].replace(/\s+/g, " ").trim()})` : "";

  if (/\b(?:half[\s-]?year|six\s+months?\s+ended|6\s+months?\s+ended|h1\b|h2\b)/i.test(lower)) {
    const label = fyMatch ? `${fyMatch[1].toUpperCase()}${suffix}` : `Half-Year${suffix}`;
    return { frequency: "half_year", isCumulative: true, periodLabel: label };
  }

  if (/\b(?:nine\s+months?\s+ended|9\s+months?\s+ended|9m\b)/i.test(lower)) {
    const label = fyMatch ? `${fyMatch[1].toUpperCase()}${suffix}` : `Nine-Month${suffix}`;
    return { frequency: "nine_month", isCumulative: true, periodLabel: label };
  }

  if (/\b(?:quarter\s+ended|three\s+months?\s+ended|3\s+months?\s+ended|q[1-4]\s*fy|quarterly)\b/i.test(lower)) {
    const label = fyMatch ? `${fyMatch[1].toUpperCase()}${suffix}` : `Quarterly${suffix}`;
    return { frequency: "quarterly", isCumulative: false, periodLabel: label };
  }

  if (/\b(?:year\s+ended|twelve\s+months?\s+ended|12\s+months?\s+ended|annual\s+report|full[\s-]?year|fy\s*20\d{2})\b/i.test(lower)) {
    const label = fyMatch ? `${fyMatch[1].toUpperCase()}${suffix}` : `Annual${suffix}`;
    return { frequency: "annual", isCumulative: true, periodLabel: label };
  }

  return { frequency: "half_year", isCumulative: true, periodLabel: fyMatch ? `${fyMatch[1].toUpperCase()}${suffix}` : `Unspecified${suffix}` };
}

/** Detects whether a financial statement text is consolidated or standalone. */
export function detectConsolidationBasis(text: string): ConsolidationBasis {
  const sample = text.slice(0, 4000).toLowerCase();
  const hasConsolidated = /\bconsolidated\b/.test(sample);
  const hasStandalone = /\bstandalone\b/.test(sample);
  if (hasConsolidated && !hasStandalone) return "consolidated";
  if (hasStandalone && !hasConsolidated) return "standalone";
  if (hasConsolidated && hasStandalone) {
    // Prefer whichever appears first near "statement of cash flows"
    const cfIdx = sample.indexOf("cash flow");
    if (cfIdx >= 0) {
      const window = sample.slice(Math.max(0, cfIdx - 250), cfIdx + 250);
      if (/\bconsolidated\b/.test(window) && !/\bstandalone\b/.test(window)) return "consolidated";
      if (/\bstandalone\b/.test(window) && !/\bconsolidated\b/.test(window)) return "standalone";
    }
    return "unknown";
  }
  return "unknown";
}

const EXCHANGE_DOMAINS = [
  "nseindia.com",
  "nsearchives.nseindia.com",
  "bseindia.com",
  "sec.gov",
  "edinet-fsa.go.jp",
  "jpx.co.jp",
  "londonstockexchange.com",
];

const TRUSTED_FINANCIAL_DOMAINS = [
  "screener.in",
  "moneycontrol.com",
  "trendlyne.com",
  "reuters.com",
  "bloomberg.com",
  "wsj.com",
  "ft.com",
  "morningstar.com",
  "stockanalysis.com",
  "macrotrends.net",
  "investing.com",
  "economictimes.indiatimes.com",
  "livemint.com",
  "business-standard.com",
  "tickertape.in",
  "tijorifinance.com",
];

/**
 * Classifies a source URL's trust tier.
 * Official IR sites and exchange filings (NSE/BSE/SEC) receive highest trust.
 */
export function classifySourceTier(
  url: string,
  companyWebsite?: string | null,
  companyName?: string | null,
): SourceTrustTier {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "other";
  }

  if (EXCHANGE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return "exchange_filing";
  }

  if (companyWebsite) {
    try {
      const officialHost = new URL(companyWebsite).hostname.toLowerCase().replace(/^www\./, "");
      if (host === officialHost || host.endsWith(`.${officialHost}`)) {
        return "official_ir";
      }
    } catch {
      // ignore invalid website url
    }
  }

  // Fallback IR domain heuristic: host contains primary company brand token + investor/ir path
  if (companyName) {
    const brand = companyName
      .toLowerCase()
      .replace(/\b(limited|ltd|inc|corp|corporation|industries|holdings|plc|co)\b/g, "")
      .trim()
      .split(/\s+/)[0];
    if (brand && brand.length >= 4 && host.includes(brand) && /(investor|financial|annual|result|filing|ril\.com)/i.test(url)) {
      return "official_ir";
    }
  }

  if (TRUSTED_FINANCIAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return "trusted_financial";
  }

  return "other";
}

/**
 * Parses a financial number token from a table row, handling commas and
 * accounting-style negative parentheses e.g. `(1,23,456)` -> `-123456`.
 */
export function parseAccountingNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/^[₹$€£¥]\s*/, "");
  if (!cleaned || cleaned === "-" || cleaned === "—" || cleaned === "–" || /^n\.?a\.?$/i.test(cleaned)) {
    return null;
  }
  const isParenNegative = cleaned.startsWith("(") && cleaned.endsWith(")");
  const stripped = cleaned.replace(/[(),\s]/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(stripped)) return null;
  const num = Number(stripped);
  if (!Number.isFinite(num)) return null;
  return isParenNegative ? -Math.abs(num) : num;
}

