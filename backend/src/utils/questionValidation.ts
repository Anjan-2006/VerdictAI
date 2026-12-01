/**
 * Reliable company/ticker detection and investment-question relevance validation.
 * Reused by both POST /api/research (PART 1) and Report Chat scope enforcement (PART 2).
 *
 * Avoids naive substring matching by using word-boundary token matching, explicit ticker
 * recognition ($TICKER, TICKER.NS), acronym exclusion lists, and conglomerate ambiguity handling.
 */

export interface CompanyCatalogEntry {
  symbol: string;
  name: string;
  curated: boolean;
  /** Group key for demerged/shared-brand listings (e.g. TMPV.NS and TMCV.NS both match "Tata Motors"). */
  brandGroup?: string;
  /** Case-insensitive multi-word or distinctive single-word names/aliases (word-boundary matched). */
  aliases: string[];
  /** Tickers that require either uppercase in text, $ prefix, or exchange suffix (e.g. V, LT, META, MS). */
  strictTickers?: string[];
}

export const COMPANY_CATALOG: CompanyCatalogEntry[] = [
  // Curated Indian (NSE)
  {
    symbol: "TCS.NS",
    name: "Tata Consultancy Services",
    curated: true,
    aliases: ["tata consultancy services", "tata consultancy", "tcs", "tcs.ns"],
  },
  {
    symbol: "RELIANCE.NS",
    name: "Reliance Industries",
    curated: true,
    aliases: ["reliance industries", "reliance", "reliance.ns", "ril"],
  },
  {
    symbol: "INFY.NS",
    name: "Infosys",
    curated: true,
    aliases: ["infosys", "infy", "infy.ns"],
  },
  {
    symbol: "HDFCBANK.NS",
    name: "HDFC Bank",
    curated: true,
    aliases: ["hdfc bank", "hdfcbank", "hdfcbank.ns", "hdfc"],
  },
  {
    symbol: "ICICIBANK.NS",
    name: "ICICI Bank",
    curated: true,
    aliases: ["icici bank", "icicibank", "icicibank.ns", "icici"],
  },
  {
    symbol: "WIPRO.NS",
    name: "Wipro",
    curated: true,
    aliases: ["wipro", "wipro.ns"],
  },
  {
    symbol: "ITC.NS",
    name: "ITC Limited",
    curated: true,
    aliases: ["itc limited", "itc ltd", "itc.ns"],
    strictTickers: ["ITC"],
  },
  {
    symbol: "TMPV.NS",
    name: "Tata Motors Passenger Vehicles",
    curated: true,
    brandGroup: "tata_motors",
    aliases: [
      "tata motors passenger vehicles",
      "tata motors passenger",
      "tata motors",
      "tatamotors",
      "tatamotors.ns",
      "tmpv",
      "tmpv.ns",
    ],
  },
  {
    symbol: "TMCV.NS",
    name: "Tata Motors (Commercial Vehicles)",
    curated: true,
    brandGroup: "tata_motors",
    aliases: [
      "tata motors commercial vehicles",
      "tata motors commercial",
      "tata motors limited",
      "tata motors",
      "tatamotors",
      "tatamotors.ns",
      "tmcv",
      "tmcv.ns",
    ],
  },
  {
    symbol: "SBIN.NS",
    name: "State Bank of India",
    curated: true,
    aliases: ["state bank of india", "sbin", "sbin.ns"],
    strictTickers: ["SBI"],
  },
  {
    symbol: "BHARTIARTL.NS",
    name: "Bharti Airtel",
    curated: true,
    aliases: ["bharti airtel", "airtel", "bhartiartl", "bhartiartl.ns"],
  },
  {
    symbol: "HCLTECH.NS",
    name: "HCL Technologies",
    curated: true,
    aliases: ["hcl technologies", "hcltech", "hcltech.ns", "hcl tech"],
  },
  {
    symbol: "LT.NS",
    name: "Larsen & Toubro",
    curated: true,
    aliases: ["larsen & toubro", "larsen and toubro", "l&t", "lt.ns"],
  },

  // Curated US (NASDAQ / NYSE)
  {
    symbol: "NVDA",
    name: "NVIDIA",
    curated: true,
    aliases: ["nvidia", "nvidia corp", "nvidia corporation", "nvda"],
  },
  {
    symbol: "AAPL",
    name: "Apple",
    curated: true,
    aliases: ["apple", "apple inc", "aapl"],
  },
  {
    symbol: "MSFT",
    name: "Microsoft",
    curated: true,
    aliases: ["microsoft", "msft"],
  },
  {
    symbol: "AMZN",
    name: "Amazon",
    curated: true,
    aliases: ["amazon", "amzn"],
  },
  {
    symbol: "GOOGL",
    name: "Alphabet",
    curated: true,
    aliases: ["alphabet", "google", "googl", "goog"],
  },
  {
    symbol: "META",
    name: "Meta Platforms",
    curated: true,
    aliases: ["meta platforms", "facebook"],
    strictTickers: ["META"],
  },
  {
    symbol: "TSLA",
    name: "Tesla",
    curated: true,
    aliases: ["tesla", "tsla"],
  },
  {
    symbol: "AMD",
    name: "Advanced Micro Devices",
    curated: true,
    aliases: ["advanced micro devices"],
    strictTickers: ["AMD"],
  },
  {
    symbol: "NFLX",
    name: "Netflix",
    curated: true,
    aliases: ["netflix", "nflx"],
  },
  {
    symbol: "BRK-B",
    name: "Berkshire Hathaway",
    curated: true,
    aliases: ["berkshire hathaway", "berkshire", "brk-b", "brk.b", "brk-a", "brk.a"],
  },
  {
    symbol: "JPM",
    name: "JPMorgan Chase",
    curated: true,
    aliases: ["jpmorgan chase", "jpmorgan", "jp morgan", "jpm"],
  },
  {
    symbol: "V",
    name: "Visa",
    curated: true,
    aliases: ["visa inc", "visa"],
  },
  {
    symbol: "7203.T",
    name: "Toyota Motor",
    curated: true,
    aliases: ["toyota motor", "toyota", "7203.t"],
  },

  // Well-known non-curated companies (detected to catch cross-company mismatches accurately)
  { symbol: "INTC", name: "Intel", curated: false, aliases: ["intel", "intel corp", "intc"] },
  { symbol: "ORCL", name: "Oracle", curated: false, aliases: ["oracle", "orcl"] },
  { symbol: "CRM", name: "Salesforce", curated: false, aliases: ["salesforce"], strictTickers: ["CRM"] },
  { symbol: "IBM", name: "IBM", curated: false, aliases: ["international business machines"], strictTickers: ["IBM"] },
  { symbol: "CSCO", name: "Cisco", curated: false, aliases: ["cisco", "csco"] },
  { symbol: "ADBE", name: "Adobe", curated: false, aliases: ["adobe", "adbe"] },
  { symbol: "QCOM", name: "Qualcomm", curated: false, aliases: ["qualcomm", "qcom"] },
  { symbol: "AVGO", name: "Broadcom", curated: false, aliases: ["broadcom", "avgo"] },
  { symbol: "TSM", name: "TSMC", curated: false, aliases: ["tsmc", "taiwan semiconductor"], strictTickers: ["TSM"] },
  { symbol: "PLTR", name: "Palantir", curated: false, aliases: ["palantir", "pltr"] },
  { symbol: "UBER", name: "Uber", curated: false, aliases: ["uber technologies", "uber"] },
  { symbol: "SHOP", name: "Shopify", curated: false, aliases: ["shopify"] },
  { symbol: "SPOT", name: "Spotify", curated: false, aliases: ["spotify"] },
  { symbol: "DIS", name: "Disney", curated: false, aliases: ["walt disney", "disney"] },
  { symbol: "WMT", name: "Walmart", curated: false, aliases: ["walmart", "wmt"] },
  { symbol: "COST", name: "Costco", curated: false, aliases: ["costco"] },
  { symbol: "KO", name: "Coca-Cola", curated: false, aliases: ["coca-cola", "coca cola"] },
  { symbol: "PEP", name: "PepsiCo", curated: false, aliases: ["pepsico", "pepsi"] },
  { symbol: "MA", name: "Mastercard", curated: false, aliases: ["mastercard"] },
  { symbol: "GS", name: "Goldman Sachs", curated: false, aliases: ["goldman sachs"] },
  { symbol: "MS", name: "Morgan Stanley", curated: false, aliases: ["morgan stanley"] },
  { symbol: "BABA", name: "Alibaba", curated: false, aliases: ["alibaba", "baba"] },
  { symbol: "SONY", name: "Sony", curated: false, aliases: ["sony"] },
  { symbol: "SAMSUNG", name: "Samsung", curated: false, aliases: ["samsung", "samsung electronics"] },
  { symbol: "MARUTI.NS", name: "Maruti Suzuki", curated: false, aliases: ["maruti suzuki", "maruti", "maruti.ns"] },
  { symbol: "M&M.NS", name: "Mahindra & Mahindra", curated: false, aliases: ["mahindra & mahindra", "mahindra and mahindra"] },
  { symbol: "BAJFINANCE.NS", name: "Bajaj Finance", curated: false, aliases: ["bajaj finance", "bajfinance", "bajfinance.ns"] },
  { symbol: "SUNPHARMA.NS", name: "Sun Pharma", curated: false, aliases: ["sun pharma", "sun pharmaceutical", "sunpharma.ns"] },
  { symbol: "AXISBANK.NS", name: "Axis Bank", curated: false, aliases: ["axis bank", "axisbank", "axisbank.ns"] },
  { symbol: "KOTAKBANK.NS", name: "Kotak Mahindra Bank", curated: false, aliases: ["kotak mahindra", "kotak bank", "kotakbank.ns"] },
  { symbol: "TECHM.NS", name: "Tech Mahindra", curated: false, aliases: ["tech mahindra", "techm", "techm.ns"] },
  { symbol: "TATASTEEL.NS", name: "Tata Steel", curated: false, aliases: ["tata steel", "tatasteel", "tatasteel.ns"] },
  { symbol: "TATAPOWER.NS", name: "Tata Power", curated: false, aliases: ["tata power", "tatapower", "tatapower.ns"] },
  { symbol: "TITAN.NS", name: "Titan Company", curated: false, aliases: ["titan company", "titan.ns"] },
  { symbol: "ZOMATO.NS", name: "Zomato", curated: false, aliases: ["zomato", "zomato.ns"] },
  { symbol: "ADANIENT.NS", name: "Adani Enterprises", curated: false, aliases: ["adani enterprises", "adanient", "adanient.ns"] },
  { symbol: "ADANIPORTS.NS", name: "Adani Ports", curated: false, aliases: ["adani ports", "adaniports", "adaniports.ns"] },
];

interface AmbiguousGroup {
  term: string;
  label: string;
  examples: string;
  relatedSymbols: string[];
  /** Specific company phrases that disambiguate this group term. */
  disambiguators: string[];
}

const AMBIGUOUS_GROUPS: AmbiguousGroup[] = [
  {
    term: "tata",
    label: "Tata",
    examples: "Tata Consultancy Services (TCS.NS), Tata Motors (TMPV.NS / TMCV.NS), Tata Steel, or Tata Power",
    relatedSymbols: ["TCS.NS", "TMPV.NS", "TMCV.NS", "TATASTEEL.NS", "TATAPOWER.NS"],
    disambiguators: [
      "tata consultancy",
      "tata motors",
      "tata steel",
      "tata power",
      "tata consumer",
      "tata elxsi",
      "tata chemicals",
      "tata communications",
      "tata group",
    ],
  },
  {
    term: "adani",
    label: "Adani",
    examples: "Adani Enterprises, Adani Ports, Adani Green, or Adani Power",
    relatedSymbols: ["ADANIENT.NS", "ADANIPORTS.NS"],
    disambiguators: ["adani enterprises", "adani ports", "adani green", "adani power", "adani total", "adani group"],
  },
  {
    term: "bajaj",
    label: "Bajaj",
    examples: "Bajaj Finance, Bajaj Finserv, or Bajaj Auto",
    relatedSymbols: ["BAJFINANCE.NS"],
    disambiguators: ["bajaj finance", "bajaj finserv", "bajaj auto", "bajaj holdings"],
  },
  {
    term: "mahindra",
    label: "Mahindra",
    examples: "Mahindra & Mahindra or Tech Mahindra",
    relatedSymbols: ["M&M.NS", "TECHM.NS"],
    disambiguators: ["mahindra & mahindra", "mahindra and mahindra", "tech mahindra"],
  },
];

const NON_TICKER_ACRONYMS = new Set([
  "AI", "IT", "EV", "PE", "PB", "PS", "EPS", "FCF", "OCF", "ROE", "ROA", "ROIC", "ROC", "EBITDA", "EBIT",
  "CAGR", "DCF", "IPO", "ETF", "GDP", "CEO", "CFO", "COO", "CTO", "USD", "INR", "EUR", "GBP", "JPY",
  "NSE", "BSE", "NYSE", "NASDAQ", "YOY", "QOQ", "TTM", "FY", "Q1", "Q2", "Q3", "Q4", "H1", "H2",
  "US", "USA", "UK", "EU", "IN", "SAAS", "B2B", "B2C", "CAPEX", "OPEX", "WACC", "ESG", "API",
  "GPU", "CPU", "LLM", "OEM", "SUV", "ICE", "NIM", "NPA", "CASA", "ARPU", "AUM", "PAT", "PBT", "NAV",
  "RBI", "FED", "SEC", "SEBI", "GST", "FMP", "PDF", "FAQ", "PRO", "MAX", "MIN", "AVG", "EST",
  "BUY", "SELL", "HOLD", "LONG", "SHORT", "RISK", "DEBT", "CASH", "FLOW", "BULL", "BEAR",
]);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWordBoundaryMatch(text: string, phrase: string, caseSensitive = false): boolean {
  const flags = caseSensitive ? "" : "i";
  // Use custom token boundaries that work cleanly with symbols like L&T, BRK-B, TCS.NS
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegex(phrase)}(?=$|[^A-Za-z0-9])`, flags);
  return pattern.test(text);
}

export interface DetectedCompanyRef {
  symbol: string;
  name: string;
  curated: boolean;
  brandGroup?: string;
  matchedTerm: string;
}

export interface DetectedReferences {
  companies: DetectedCompanyRef[];
  ambiguousGroups: AmbiguousGroup[];
}

export function findCatalogCompany(symbol: string): CompanyCatalogEntry | undefined {
  const norm = symbol.trim().toUpperCase();
  return COMPANY_CATALOG.find((c) => c.symbol.toUpperCase() === norm);
}

/**
 * Detects explicit company names, ticker references, and ambiguous conglomerate terms
 * mentioned in free-form text (investment question or chat message).
 */
export function detectCompanyReferences(text: string): DetectedReferences {
  const companies: DetectedCompanyRef[] = [];
  const seenKeys = new Set<string>();

  const addRef = (ref: DetectedCompanyRef) => {
    const key = ref.brandGroup ? `group:${ref.brandGroup}` : `sym:${ref.symbol.toUpperCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    companies.push(ref);
  };

  // 1. Check curated & known companies by aliases and strict tickers
  for (const entry of COMPANY_CATALOG) {
    let matched: string | null = null;
    for (const alias of entry.aliases) {
      if (hasWordBoundaryMatch(text, alias, false)) {
        matched = alias;
        break;
      }
    }
    if (!matched && entry.strictTickers) {
      for (const ticker of entry.strictTickers) {
        if (hasWordBoundaryMatch(text, ticker, true) || hasWordBoundaryMatch(text, `$${ticker}`, false)) {
          matched = ticker;
          break;
        }
      }
    }
    if (!matched && entry.symbol.length >= 1) {
      // Explicit $SYMBOL always matches (e.g. $V, $NVDA)
      if (hasWordBoundaryMatch(text, `$${entry.symbol}`, false)) {
        matched = `$${entry.symbol}`;
      }
    }
    if (matched) {
      addRef({
        symbol: entry.symbol,
        name: entry.name,
        curated: entry.curated,
        brandGroup: entry.brandGroup,
        matchedTerm: matched,
      });
    }
  }

  // 2. Detect explicit ticker syntax not in catalog ($TICKER or EXCHANGE-suffixed like XYZ.NS / XYZ.BO)
  const explicitTickerRegex = /(?:^|[^A-Za-z0-9])(?:\$([A-Z]{1,6}(?:[.-][A-Z0-9]{1,3})?)|([A-Z0-9]{2,14}\.(?:NS|BO|TO|L|T|HK|AX)))(?=$|[^A-Za-z0-9])/g;
  for (const m of text.matchAll(explicitTickerRegex)) {
    const rawSym = (m[1] || m[2] || "").toUpperCase();
    if (!rawSym || NON_TICKER_ACRONYMS.has(rawSym)) continue;
    const known = findCatalogCompany(rawSym);
    if (known) {
      addRef({
        symbol: known.symbol,
        name: known.name,
        curated: known.curated,
        brandGroup: known.brandGroup,
        matchedTerm: m[1] ? `$${rawSym}` : rawSym,
      });
    } else {
      addRef({
        symbol: rawSym,
        name: rawSym,
        curated: false,
        matchedTerm: m[1] ? `$${rawSym}` : rawSym,
      });
    }
  }

  // 3. Detect ambiguous conglomerate terms (e.g. standalone "Tata" without "TCS"/"Motors"/"Steel")
  const ambiguousGroups: AmbiguousGroup[] = [];
  for (const grp of AMBIGUOUS_GROUPS) {
    if (!hasWordBoundaryMatch(text, grp.term, false)) continue;
    const isDisambiguated =
      grp.disambiguators.some((d) => hasWordBoundaryMatch(text, d, false)) ||
      companies.some((c) => grp.relatedSymbols.includes(c.symbol));
    if (!isDisambiguated) {
      ambiguousGroups.push(grp);
    }
  }

  return { companies, ambiguousGroups };
}

export interface QuestionValidationResult {
  status: "valid" | "mismatch" | "ambiguous";
  message?: string;
  detectedCompanies: DetectedCompanyRef[];
  suggestedSymbol?: string;
  suggestedCompanyName?: string;
}

function matchesSelectedCompany(
  ref: DetectedCompanyRef,
  selectedSymbol: string,
  selectedEntry: CompanyCatalogEntry | undefined,
  selectedCompanyName?: string | null,
): boolean {
  const normSelected = selectedSymbol.trim().toUpperCase();
  const baseSelected = normSelected.split(".")[0];
  const refBase = ref.symbol.toUpperCase().split(".")[0];

  if (ref.symbol.toUpperCase() === normSelected) return true;
  if (refBase === baseSelected && baseSelected.length >= 2) return true;
  if (selectedEntry?.brandGroup && ref.brandGroup && selectedEntry.brandGroup === ref.brandGroup) {
    return true;
  }
  if (selectedCompanyName && selectedCompanyName.toLowerCase().includes(ref.name.toLowerCase())) {
    return true;
  }
  return false;
}

/**
 * Validates that an investment question matches the currently selected company/ticker.
 * - General questions with no company reference are valid.
 * - Questions naming the selected company (even in comparison with a peer) are valid.
 * - Questions naming another company without referencing the selected company are rejected (`mismatch`).
 * - Questions using an ambiguous group name (e.g. "Tata" alone) prompt the user to clarify (`ambiguous`).
 */
export function validateQuestionAgainstCompany(
  selectedSymbol: string,
  question: string,
  selectedCompanyName?: string | null,
): QuestionValidationResult {
  const trimmed = question.trim();
  if (!trimmed) {
    return { status: "valid", detectedCompanies: [] };
  }

  const normSelected = selectedSymbol.trim().toUpperCase();
  const selectedEntry = findCatalogCompany(normSelected);
  const displaySelected = selectedCompanyName || selectedEntry?.name || normSelected;

  const { companies, ambiguousGroups } = detectCompanyReferences(trimmed);

  // Also check if the user explicitly typed the selected symbol or custom company name
  const mentionsSelectedDirectly =
    hasWordBoundaryMatch(trimmed, normSelected, false) ||
    (normSelected.includes(".") &&
      normSelected.split(".")[0].length >= 3 &&
      hasWordBoundaryMatch(trimmed, normSelected.split(".")[0], false)) ||
    Boolean(selectedCompanyName && selectedCompanyName.length >= 3 && hasWordBoundaryMatch(trimmed, selectedCompanyName, false));

  const mentionsSelected =
    mentionsSelectedDirectly ||
    companies.some((ref) => matchesSelectedCompany(ref, normSelected, selectedEntry, selectedCompanyName));

  const mismatchedCompanies = companies.filter(
    (ref) => !matchesSelectedCompany(ref, normSelected, selectedEntry, selectedCompanyName),
  );

  // Explicit mismatch: another company is named and the selected company is NOT the subject
  if (mismatchedCompanies.length > 0 && !mentionsSelected) {
    const primary = mismatchedCompanies[0];
    const primaryLabel = primary.name !== primary.symbol ? `${primary.name} (${primary.symbol})` : primary.symbol;
    const selectedLabel = displaySelected !== normSelected ? `${displaySelected} (${normSelected})` : normSelected;

    const suggestion = primary.curated
      ? `Please select ${primaryLabel} from the company selector or rewrite your question to focus on ${selectedLabel}.`
      : `Please switch the selected company to ${primaryLabel} or rewrite your question to focus on ${selectedLabel}.`;

    return {
      status: "mismatch",
      message: `Company mismatch: your question references ${primaryLabel}, but you have ${selectedLabel} selected. ${suggestion}`,
      detectedCompanies: mismatchedCompanies,
      suggestedSymbol: primary.curated ? primary.symbol : undefined,
      suggestedCompanyName: primary.curated ? primary.name : undefined,
    };
  }

  // Ambiguous conglomerate reference (e.g. "Tata" without specifying TCS vs Tata Motors)
  if (ambiguousGroups.length > 0 && !mentionsSelected) {
    const grp = ambiguousGroups[0];
    const selectedLabel = displaySelected !== normSelected ? `${displaySelected} (${normSelected})` : normSelected;
    const isRelated = grp.relatedSymbols.includes(normSelected);
    return {
      status: "ambiguous",
      message: isRelated
        ? `Your question mentions "${grp.label}", which can refer to multiple companies (${grp.examples}). Please clarify your question to specifically reference ${selectedLabel}.`
        : `Your question mentions "${grp.label}" (${grp.examples}), which does not clearly match your selected company ${selectedLabel}. Please select the specific company you want to analyze or rewrite your question for ${selectedLabel}.`,
      detectedCompanies: companies,
    };
  }

  return {
    status: "valid",
    detectedCompanies: companies,
  };
}

