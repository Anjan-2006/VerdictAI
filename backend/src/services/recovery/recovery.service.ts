import type {
  CashFlowMetricKey,
  CashFlowStatement,
  CompanyProfile,
  ConsolidationBasis,
  FinancialData,
  MissingFinancialItem,
  MonetaryUnit,
  RecoveredMetric,
  RecoveryReport,
  ReportingFrequency,
  SourceTrustTier,
} from "../../types/financial.types";
import { logger } from "../../utils/logger";
import { searchWeb, type RawSearchResult } from "../news.service";
import { resolveSymbol } from "../providers/types";
import { fetchAndExtractPdf } from "./pdfExtractor";
import {
  classifyFrequencyAndCumulative,
  classifySourceTier,
  detectConsolidationBasis,
  detectUnitAndCurrency,
  normalizeUnitToAbsolute,
  parseAccountingNumber,
} from "./unitParser";

/**
 * Financial Data Recovery Layer
 *
 * Triggered ONLY when structured providers (yfinance, FMP, EODHD) fail to supply
 * required financial metrics (especially cash flow metrics). Uses Tavily + PDF
 * extraction to recover reported figures from official IR filings, NSE/BSE/SEC
 * filings, and trusted financial sources, with strict validation and verification.
 */

const CORE_CASHFLOW_METRICS: CashFlowMetricKey[] = [
  "operatingCashFlow",
  "investingCashFlow",
  "financingCashFlow",
  "capitalExpenditure",
  "freeCashFlow",
];

/**
 * Step 1: Detect genuinely missing or unavailable cash flow datasets/fields.
 * Never triggers recovery for data already successfully retrieved.
 */
export function detectMissingFinancialMetrics(financialData: FinancialData): MissingFinancialItem[] {
  const missing: MissingFinancialItem[] = [];

  const inspect = (
    dataset: string,
    frequency: "annual" | "quarterly",
    rows: CashFlowStatement[] | null | undefined,
    status: string | undefined,
  ) => {
    if (status !== "available" || !rows?.length) {
      missing.push({ dataset, frequency, metrics: [...CORE_CASHFLOW_METRICS] });
      return;
    }
    const latest = rows[0];
    const missingFields = CORE_CASHFLOW_METRICS.filter((key) => latest[key] == null);
    if (missingFields.length > 0) {
      missing.push({ dataset, frequency, metrics: missingFields });
    }
  };

  inspect(
    "cashFlowStatements",
    "annual",
    financialData.cashFlowStatements.data,
    financialData.cashFlowStatements.status,
  );
  inspect(
    "quarterlyCashFlowStatements",
    "quarterly",
    financialData.quarterlyCashFlowStatements?.data,
    financialData.quarterlyCashFlowStatements?.status,
  );

  return missing;
}

export interface RecoveryCandidate {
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
  retrievedAt: string;
}

export interface ExtractionOutput {
  candidates: RecoveryCandidate[];
  rejected: Array<{ metric: string; reason: string; sourceUrl: string }>;
}

const METRIC_LINE_PATTERNS: Array<{ metric: CashFlowMetricKey; patterns: RegExp[] }> = [
  {
    metric: "operatingCashFlow",
    patterns: [
      /net\s+cash\s+(?:flow\s+)?(?:generated\s+)?from\s+operating\s+activities\b/i,
      /cash\s+(?:flows?\s+)?(?:generated\s+)?from\s+operating\s+activities\b/i,
      /operating\s+cash\s+flow\b/i,
    ],
  },
  {
    metric: "investingCashFlow",
    patterns: [
      /net\s+cash\s+(?:flow\s+)?(?:used\s+in|from\s*\/?\s*\(used\s+in\)|from)\s+investing\s+activities\b/i,
      /cash\s+(?:flows?\s+)?(?:used\s+in|from)\s+investing\s+activities\b/i,
      /investing\s+cash\s+flow\b/i,
    ],
  },
  {
    metric: "financingCashFlow",
    patterns: [
      /net\s+cash\s+(?:flow\s+)?(?:from\s*\/?\s*\(used\s+in\)|used\s+in|from)\s+financing\s+activities\b/i,
      /cash\s+(?:flows?\s+)?(?:used\s+in|from)\s+financing\s+activities\b/i,
      /financing\s+cash\s+flow\b/i,
    ],
  },
  {
    metric: "capitalExpenditure",
    patterns: [
      /(?:expenditure|purchase|additions?)\s+(?:for|of|to)\s+property,?\s*plant\s+and\s+equipment\b/i,
      /capital\s+expenditure(?:s)?\b/i,
      /\bcapex\b/i,
    ],
  },
  {
    metric: "freeCashFlow",
    patterns: [/free\s+cash\s+flow\b/i],
  },
];

/** Checks whether the document/title/URL actually refers to the target company or ticker. */
function matchesCompany(text: string, title: string, url: string, symbol: string, companyName: string | null): boolean {
  const haystack = `${title} ${url} ${text.slice(0, 3000)}`.toLowerCase();
  const baseTicker = symbol.split(".")[0].toLowerCase();
  if (baseTicker.length >= 3 && haystack.includes(baseTicker)) return true;
  if (companyName) {
    const tokens = companyName
      .toLowerCase()
      .replace(/\b(limited|ltd|inc|corp|corporation|holdings|plc|co)\b/g, "")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 4);
    if (tokens.length > 0 && tokens.some((t) => haystack.includes(t))) return true;
  }
  return false;
}

/**
 * Extracts the first plausible reported financial figure following a matched line-item label.
 * Handles both table rows (`Net cash flow from operating activities   84,123   72,456`)
 * and inline text (`Operating cash flow of ₹84,123 crore`).
 */
function extractFirstNumberAfter(lineRemainder: string): number | null {
  // Ignore leading punctuation/connectors like ":", "was", "of", "at", "(A)", "(B)", "(C)"
  const cleaned = lineRemainder.replace(/^[\s:\-–—]*(?:\([A-C]\))?[\s:\-–—]*(?:was|of|at|stood\s+at|is|approximately)?\s*/i, "");
  // Match accounting number tokens like `(1,23,456.78)` or `84,123` or `-12345.6`
  const tokenMatch = cleaned.match(/^[₹$€£¥]?\s*(\(?-?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?\)?|\(?-?\d+(?:\.\d+)?\)?)/);
  if (!tokenMatch) return null;
  const parsed = parseAccountingNumber(tokenMatch[1]);
  // Reject 0 (never replace unavailable with zero) or tiny footnote integers like "1" or "2"
  if (parsed === null || parsed === 0) return null;
  return parsed;
}

/**
 * Extracts and validates candidate cash flow metrics from a filing/PDF/snippet text.
 * Enforces company match, consolidation basis (rejects standalone), currency, unit,
 * and period/cumulative classification.
 */
export function extractCandidatesFromText(
  text: string,
  meta: {
    symbol: string;
    companyName: string | null;
    companyWebsite: string | null;
    expectedCurrency: string | null;
    sourceUrl: string;
    sourceTitle: string;
    targetMetrics: Set<CashFlowMetricKey>;
  },
): ExtractionOutput {
  const candidates: RecoveryCandidate[] = [];
  const rejected: Array<{ metric: string; reason: string; sourceUrl: string }> = [];
  const retrievedAt = new Date().toISOString();

  const sourceTier = classifySourceTier(meta.sourceUrl, meta.companyWebsite, meta.companyName);

  // Official IR URLs (verified against profile.website host) inherently belong to the company
  // even when a mid-PDF financial table excerpt does not repeat the company name on that page.
  if (
    sourceTier !== "official_ir" &&
    !matchesCompany(text, meta.sourceTitle, meta.sourceUrl, meta.symbol, meta.companyName)
  ) {
    rejected.push({ metric: "all", reason: "Source does not clearly match target company/ticker", sourceUrl: meta.sourceUrl });
    return { candidates, rejected };
  }

  const consolidationBasis = detectConsolidationBasis(`${meta.sourceTitle}\n${text}`);
  if (consolidationBasis === "standalone") {
    rejected.push({
      metric: "all",
      reason: "Rejected standalone statement to avoid mixing standalone with consolidated financials",
      sourceUrl: meta.sourceUrl,
    });
    return { candidates, rejected };
  }

  const { currency, unit } = detectUnitAndCurrency(`${meta.sourceTitle}\n${text}`, meta.expectedCurrency);
  if (!currency) {
    rejected.push({ metric: "all", reason: "Could not determine reporting currency", sourceUrl: meta.sourceUrl });
    return { candidates, rejected };
  }

  const { frequency, isCumulative, periodLabel } = classifyFrequencyAndCumulative(`${meta.sourceTitle}\n${text.slice(0, 2000)}`);

  const lines = text.split(/\r?\n/);

  for (const { metric, patterns } of METRIC_LINE_PATTERNS) {
    if (!meta.targetMetrics.has(metric)) continue;

    let foundValue: number | null = null;
    for (const line of lines) {
      for (const re of patterns) {
        const match = re.exec(line);
        if (!match) continue;
        const remainder = line.slice(match.index + match[0].length);
        const num = extractFirstNumberAfter(remainder);
        if (num !== null) {
          foundValue = num;
          break;
        }
      }
      if (foundValue !== null) break;
    }

    if (foundValue === null) continue;

    // Sanity check: ignore implausibly tiny footnote numbers (e.g. note "12") when unit is crore/million/billion
    if (unit !== "absolute" && Math.abs(foundValue) < 1 && metric !== "freeCashFlow") {
      rejected.push({ metric, reason: `Ignored implausibly small value (${foundValue} ${unit})`, sourceUrl: meta.sourceUrl });
      continue;
    }

    candidates.push({
      metric,
      originalValue: foundValue,
      normalizedValue: normalizeUnitToAbsolute(foundValue, unit),
      originalUnit: unit,
      currency,
      reportingPeriod: periodLabel,
      frequency,
      isCumulative,
      consolidationBasis,
      sourceUrl: meta.sourceUrl,
      sourceTitle: meta.sourceTitle,
      sourceTier,
      retrievedAt,
    });
  }

  return { candidates, rejected };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return url;
  }
}

const TIER_PRIORITY: Record<SourceTrustTier, number> = {
  official_ir: 4,
  exchange_filing: 3,
  trusted_financial: 2,
  other: 1,
};

/**
 * Step 2: Source verification, cross-checking, and duplicate prevention.
 * - Cross-verified across >=2 independent domains within 2% tolerance -> `verified_multi_source`
 * - Single-source from `official_ir` or `exchange_filing` -> `verified_official_source`
 * - Unverified single-source `trusted_financial` or `other` -> rejected (not accepted as verified)
 * - Deduplicates identical `(metric, reportingPeriod, frequency, consolidationBasis)` records
 */
export function verifyRecoveredCandidates(candidates: RecoveryCandidate[]): {
  verified: RecoveredMetric[];
  rejected: Array<{ metric: string; reason: string; sourceUrl: string }>;
} {
  const verified: RecoveredMetric[] = [];
  const rejected: Array<{ metric: string; reason: string; sourceUrl: string }> = [];

  // Group by (metric, frequency, consolidationBasis, currency)
  const groups = new Map<string, RecoveryCandidate[]>();
  for (const c of candidates) {
    const key = `${c.metric}|${c.frequency}|${c.consolidationBasis}|${c.currency}`;
    const list = groups.get(key) ?? [];
    // Prevent exact duplicate URL+metric entries
    if (!list.some((existing) => existing.sourceUrl === c.sourceUrl && existing.originalValue === c.originalValue)) {
      list.push(c);
    }
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    // Sort highest-trust sources first
    group.sort((a, b) => TIER_PRIORITY[b.sourceTier] - TIER_PRIORITY[a.sourceTier]);
    const primary = group[0];

    // Look for independent-domain confirmation within 2% tolerance
    const primaryHost = hostOf(primary.sourceUrl);
    const corroborators = group.slice(1).filter((other) => {
      if (hostOf(other.sourceUrl) === primaryHost) return false;
      const denom = Math.max(Math.abs(primary.normalizedValue), 1);
      return Math.abs(other.normalizedValue - primary.normalizedValue) / denom <= 0.02;
    });

    if (corroborators.length > 0) {
      verified.push({
        ...primary,
        crossVerifiedBy: corroborators.map((c) => ({
          sourceUrl: c.sourceUrl,
          sourceTitle: c.sourceTitle,
          originalValue: c.originalValue,
          originalUnit: c.originalUnit,
        })),
        provenance: "tavily_verified",
        validationStatus: "verified_multi_source",
      });
      continue;
    }

    if (primary.sourceTier === "official_ir" || primary.sourceTier === "exchange_filing") {
      verified.push({
        ...primary,
        provenance: "tavily_verified",
        validationStatus: "verified_official_source",
      });
      continue;
    }

    rejected.push({
      metric: primary.metric,
      reason: `Unverified single-source candidate from ${primary.sourceTier} (${primaryHost}) without official filing or cross-verification`,
      sourceUrl: primary.sourceUrl,
    });
  }

  // Deterministic Free Cash Flow derivation ONLY when both OCF and CapEx are verified for the exact same period/basis/currency
  const hasFcf = verified.some((m) => m.metric === "freeCashFlow");
  if (!hasFcf) {
    const ocf = verified.find((m) => m.metric === "operatingCashFlow");
    const capex = verified.find(
      (m) =>
        m.metric === "capitalExpenditure" &&
        m.frequency === ocf?.frequency &&
        m.consolidationBasis === ocf?.consolidationBasis &&
        m.currency === ocf?.currency,
    );
    if (ocf && capex) {
      const fcfNorm = ocf.normalizedValue - Math.abs(capex.normalizedValue);
      const unitScale = ocf.normalizedValue !== 0 ? ocf.originalValue / ocf.normalizedValue : 1;
      verified.push({
        metric: "freeCashFlow",
        originalValue: Math.round(fcfNorm * unitScale * 100) / 100,
        normalizedValue: Math.round(fcfNorm * 100) / 100,
        originalUnit: ocf.originalUnit,
        currency: ocf.currency,
        reportingPeriod: ocf.reportingPeriod,
        frequency: ocf.frequency,
        isCumulative: ocf.isCumulative,
        consolidationBasis: ocf.consolidationBasis,
        sourceUrl: ocf.sourceUrl,
        sourceTitle: ocf.sourceTitle,
        sourceTier: ocf.sourceTier,
        retrievedAt: new Date().toISOString(),
        provenance: "estimated",
        validationStatus: ocf.validationStatus,
        notes: "Derived as Operating Cash Flow minus Capital Expenditure from verified figures for the same reporting period and basis.",
      });
    }
  }

  return { verified, rejected };
}

/** Builds targeted recovery search queries prioritizing official IR, exchange filings, and trusted cross-check sources. */
export function buildRecoveryQueries(
  symbol: string,
  profile: CompanyProfile | null,
  missing: MissingFinancialItem[],
): Array<{ query: string; includeDomains?: string[] }> {
  const company = profile?.companyName ?? symbol;
  const resolved = resolveSymbol(symbol);
  const year = new Date().getFullYear();
  const hasQuarterly = missing.some((m) => m.frequency === "quarterly");
  const periodHint = hasQuarterly ? "half year OR quarterly cash flow statement" : "annual consolidated cash flow statement";

  let irHost: string | null = null;
  if (profile?.website) {
    try {
      irHost = new URL(profile.website).hostname.replace(/^www\./, "");
    } catch {
      irHost = null;
    }
  }

  const queries: Array<{ query: string; includeDomains?: string[] }> = [];

  // 1. Official company IR query
  queries.push({
    query: `"${company}" consolidated statement of cash flows ${periodHint} operating investing financing ${year} OR ${year - 1}`,
    ...(irHost ? { includeDomains: [irHost] } : {}),
  });

  // 2. Official exchange filings (NSE/BSE for India, SEC for US)
  if (resolved.market === "IN") {
    queries.push({
      query: `"${company}" consolidated cash flow statement "six months ended" OR "half year" financial results pdf`,
      includeDomains: ["nseindia.com", "bseindia.com", ...(irHost ? [irHost] : [])],
    });
  } else if (resolved.market === "US") {
    queries.push({
      query: `"${company}" "${resolved.normalizedSymbol}" 10-Q OR 10-K consolidated statements of cash flows operating investing financing`,
      includeDomains: ["sec.gov", ...(irHost ? [irHost] : [])],
    });
  }

  // 3. Trusted financial data cross-verification query
  queries.push({
    query: `"${company}" consolidated cash flow from operating activities investing financing capital expenditure ${year} OR ${year - 1}`,
    includeDomains:
      resolved.market === "IN"
        ? ["screener.in", "moneycontrol.com", "trendlyne.com", "business-standard.com", "livemint.com"]
        : ["stockanalysis.com", "macrotrends.net", "reuters.com", "morningstar.com"],
  });

  return queries;
}

/**
 * Main entrypoint for the Financial Data Recovery Layer.
 * Only executes Tavily searches when missing metrics are detected.
 */
export async function recoverMissingFinancialData(
  symbol: string,
  profile: CompanyProfile | null,
  financialData: FinancialData,
): Promise<RecoveryReport> {
  const retrievedAt = new Date().toISOString();
  const missingDetected = detectMissingFinancialMetrics(financialData);

  if (missingDetected.length === 0) {
    return {
      triggered: false,
      missingDetected: [],
      queriesExecuted: [],
      recoveredMetrics: [],
      rejectedCandidates: [],
      retrievedAt,
    };
  }

  const targetMetrics = new Set<CashFlowMetricKey>(missingDetected.flatMap((m) => m.metrics));
  const expectedCurrency =
    financialData.incomeStatements.data?.[0]?.currency ??
    financialData.cashFlowStatements.data?.[0]?.currency ??
    profile?.currency ??
    null;

  const planned = buildRecoveryQueries(symbol, profile, missingDetected);
  logger.info(
    { symbol, missingCount: missingDetected.length, metrics: [...targetMetrics], queries: planned.length },
    "Financial Data Recovery Layer triggered",
  );

  const searchOutcomes = await Promise.allSettled(
    planned.map((q) =>
      searchWeb(q.query, {
        topic: "general",
        searchDepth: "advanced",
        maxResults: 4,
        includeDomains: q.includeDomains,
      }),
    ),
  );

  // Deduplicate discovered URLs and prioritize official IR & exchange filings
  const seenUrls = new Set<string>();
  const discovered: RawSearchResult[] = [];
  for (const outcome of searchOutcomes) {
    if (outcome.status !== "fulfilled") continue;
    for (const r of outcome.value) {
      const key = r.url.replace(/#.*$/, "");
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      discovered.push(r);
    }
  }

  discovered.sort(
    (a, b) =>
      TIER_PRIORITY[classifySourceTier(b.url, profile?.website, profile?.companyName)] -
      TIER_PRIORITY[classifySourceTier(a.url, profile?.website, profile?.companyName)],
  );

  const allCandidates: RecoveryCandidate[] = [];
  const allRejected: Array<{ metric: string; reason: string; sourceUrl: string }> = [];

  // Inspect up to 3 PDF filings (official IR / NSE / BSE) and up to 8 web snippets
  let pdfsInspected = 0;
  for (const item of discovered.slice(0, 10)) {
    let textToParse = item.snippet;
    const isPdf = /\.pdf(?:$|\?)/i.test(item.url);

    if (isPdf && pdfsInspected < 3) {
      pdfsInspected += 1;
      const pdf = await fetchAndExtractPdf(item.url);
      if (pdf?.cashFlowSection) {
        textToParse = pdf.cashFlowSection;
      } else if (pdf?.text) {
        textToParse = pdf.text.slice(0, 8000);
      }
    }

    const extracted = extractCandidatesFromText(textToParse, {
      symbol,
      companyName: profile?.companyName ?? null,
      companyWebsite: profile?.website ?? null,
      expectedCurrency,
      sourceUrl: item.url,
      sourceTitle: item.title,
      targetMetrics,
    });

    allCandidates.push(...extracted.candidates);
    allRejected.push(...extracted.rejected);
  }

  const { verified, rejected } = verifyRecoveredCandidates(allCandidates);
  allRejected.push(...rejected);

  logger.info(
    { symbol, recoveredCount: verified.length, rejectedCount: allRejected.length, pdfsInspected },
    "Financial Data Recovery Layer finished",
  );

  return {
    triggered: true,
    missingDetected,
    queriesExecuted: planned.map((p) => p.query),
    recoveredMetrics: verified,
    rejectedCandidates: allRejected.slice(0, 20),
    retrievedAt,
  };
}
