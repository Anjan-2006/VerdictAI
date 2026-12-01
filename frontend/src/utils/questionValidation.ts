import { CURATED_COMPANIES, findCuratedCompany, type CuratedCompany } from "../data/companies";

/**
 * Frontend company/ticker relevance validation for the New Analysis page.
 * Mirrors backend/src/utils/questionValidation.ts so users receive immediate inline
 * feedback before any API call is sent, while the backend also enforces the same rule.
 */

interface CompanyAliasEntry {
  symbol: string;
  name: string;
  curated: boolean;
  brandGroup?: string;
  aliases: string[];
  strictTickers?: string[];
}

const CURATED_ALIAS_MAP: Record<string, { aliases: string[]; strictTickers?: string[]; brandGroup?: string }> = {
  "TCS.NS": { aliases: ["tata consultancy services", "tata consultancy", "tcs", "tcs.ns"] },
  "RELIANCE.NS": { aliases: ["reliance industries", "reliance", "reliance.ns", "ril"] },
  "INFY.NS": { aliases: ["infosys", "infy", "infy.ns"] },
  "HDFCBANK.NS": { aliases: ["hdfc bank", "hdfcbank", "hdfcbank.ns", "hdfc"] },
  "ICICIBANK.NS": { aliases: ["icici bank", "icicibank", "icicibank.ns", "icici"] },
  "WIPRO.NS": { aliases: ["wipro", "wipro.ns"] },
  "ITC.NS": { aliases: ["itc limited", "itc ltd", "itc.ns"], strictTickers: ["ITC"] },
  "TMPV.NS": {
    brandGroup: "tata_motors",
    aliases: ["tata motors passenger vehicles", "tata motors passenger", "tata motors", "tatamotors", "tatamotors.ns", "tmpv", "tmpv.ns"],
  },
  "TMCV.NS": {
    brandGroup: "tata_motors",
    aliases: ["tata motors commercial vehicles", "tata motors commercial", "tata motors limited", "tata motors", "tatamotors", "tatamotors.ns", "tmcv", "tmcv.ns"],
  },
  "SBIN.NS": { aliases: ["state bank of india", "sbin", "sbin.ns"], strictTickers: ["SBI"] },
  "BHARTIARTL.NS": { aliases: ["bharti airtel", "airtel", "bhartiartl", "bhartiartl.ns"] },
  "HCLTECH.NS": { aliases: ["hcl technologies", "hcltech", "hcltech.ns", "hcl tech"] },
  "LT.NS": { aliases: ["larsen & toubro", "larsen and toubro", "l&t", "lt.ns"] },
  NVDA: { aliases: ["nvidia", "nvidia corp", "nvidia corporation", "nvda"] },
  AAPL: { aliases: ["apple", "apple inc", "aapl"] },
  MSFT: { aliases: ["microsoft", "msft"] },
  AMZN: { aliases: ["amazon", "amzn"] },
  GOOGL: { aliases: ["alphabet", "google", "googl", "goog"] },
  META: { aliases: ["meta platforms", "facebook"], strictTickers: ["META"] },
  TSLA: { aliases: ["tesla", "tsla"] },
  AMD: { aliases: ["advanced micro devices"], strictTickers: ["AMD"] },
  NFLX: { aliases: ["netflix", "nflx"] },
  "BRK-B": { aliases: ["berkshire hathaway", "berkshire", "brk-b", "brk.b", "brk-a", "brk.a"] },
  JPM: { aliases: ["jpmorgan chase", "jpmorgan", "jp morgan", "jpm"] },
  V: { aliases: ["visa inc", "visa"] },
  "7203.T": { aliases: ["toyota motor", "toyota", "7203.t"] },
};

const EXTRA_KNOWN_COMPANIES: CompanyAliasEntry[] = [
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

const ALL_ENTRIES: CompanyAliasEntry[] = [
  ...CURATED_COMPANIES.map((c) => {
    const meta = CURATED_ALIAS_MAP[c.symbol];
    return {
      symbol: c.symbol,
      name: c.name,
      curated: true,
      brandGroup: meta?.brandGroup,
      aliases: meta?.aliases ?? [c.name.toLowerCase(), c.symbol.toLowerCase()],
      strictTickers: meta?.strictTickers,
    };
  }),
  ...EXTRA_KNOWN_COMPANIES,
];

const AMBIGUOUS_GROUPS = [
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
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegex(phrase)}(?=$|[^A-Za-z0-9])`, flags);
  return pattern.test(text);
}

export interface FrontendQuestionValidation {
  status: "valid" | "mismatch" | "ambiguous";
  message?: string;
  suggestedCompany?: CuratedCompany;
}

export function validateQuestionForCompany(
  selected: CuratedCompany | null,
  question: string,
): FrontendQuestionValidation {
  const trimmed = question.trim();
  if (!selected || !trimmed) return { status: "valid" };

  const normSelected = selected.symbol.toUpperCase();
  const selectedEntry = ALL_ENTRIES.find((e) => e.symbol.toUpperCase() === normSelected);

  const detected: CompanyAliasEntry[] = [];
  const seenKeys = new Set<string>();

  const addDetected = (entry: CompanyAliasEntry) => {
    const key = entry.brandGroup ? `group:${entry.brandGroup}` : `sym:${entry.symbol.toUpperCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    detected.push(entry);
  };

  for (const entry of ALL_ENTRIES) {
    const aliasHit = entry.aliases.some((a) => hasWordBoundaryMatch(trimmed, a, false));
    const strictHit = entry.strictTickers?.some(
      (t) => hasWordBoundaryMatch(trimmed, t, true) || hasWordBoundaryMatch(trimmed, `$${t}`, false),
    );
    const dollarHit = hasWordBoundaryMatch(trimmed, `$${entry.symbol}`, false);
    if (aliasHit || strictHit || dollarHit) {
      addDetected(entry);
    }
  }

  // Catch explicit ticker notation ($TICKER or EXCHANGE-suffixed)
  const explicitTickerRegex = /(?:^|[^A-Za-z0-9])(?:\$([A-Z]{1,6}(?:[.-][A-Z0-9]{1,3})?)|([A-Z0-9]{2,14}\.(?:NS|BO|TO|L|T|HK|AX)))(?=$|[^A-Za-z0-9])/g;
  for (const m of trimmed.matchAll(explicitTickerRegex)) {
    const rawSym = (m[1] || m[2] || "").toUpperCase();
    if (!rawSym || NON_TICKER_ACRONYMS.has(rawSym)) continue;
    const known = ALL_ENTRIES.find((e) => e.symbol.toUpperCase() === rawSym);
    if (known) addDetected(known);
    else addDetected({ symbol: rawSym, name: rawSym, curated: false, aliases: [rawSym] });
  }

  const isMatchForSelected = (entry: CompanyAliasEntry) => {
    if (entry.symbol.toUpperCase() === normSelected) return true;
    if (selectedEntry?.brandGroup && entry.brandGroup && selectedEntry.brandGroup === entry.brandGroup) return true;
    return false;
  };

  const mentionsSelected =
    hasWordBoundaryMatch(trimmed, normSelected, false) ||
    hasWordBoundaryMatch(trimmed, selected.name, false) ||
    detected.some(isMatchForSelected);

  const mismatched = detected.filter((e) => !isMatchForSelected(e));

  if (mismatched.length > 0 && !mentionsSelected) {
    const primary = mismatched[0];
    const primaryLabel = primary.name !== primary.symbol ? `${primary.name} (${primary.symbol})` : primary.symbol;
    const selectedLabel = `${selected.name} (${selected.symbol})`;
    const curatedSuggestion = primary.curated ? findCuratedCompany(primary.symbol) : undefined;

    return {
      status: "mismatch",
      message: `Your question mentions ${primaryLabel}, but you have ${selectedLabel} selected. Please select ${primaryLabel} from the company picker or rewrite your question to focus on ${selectedLabel}.`,
      suggestedCompany: curatedSuggestion,
    };
  }

  // Ambiguous conglomerate terms
  for (const grp of AMBIGUOUS_GROUPS) {
    if (!hasWordBoundaryMatch(trimmed, grp.term, false)) continue;
    const isDisambiguated =
      grp.disambiguators.some((d) => hasWordBoundaryMatch(trimmed, d, false)) ||
      detected.some((e) => grp.relatedSymbols.includes(e.symbol));
    if (!isDisambiguated && !mentionsSelected) {
      const selectedLabel = `${selected.name} (${selected.symbol})`;
      const isRelated = grp.relatedSymbols.includes(normSelected);
      return {
        status: "ambiguous",
        message: isRelated
          ? `Your question mentions "${grp.label}", which can refer to multiple companies (${grp.examples}). Please clarify your question to specifically reference ${selectedLabel}.`
          : `Your question mentions "${grp.label}" (${grp.examples}), which does not clearly match ${selectedLabel}. Please select the exact company you want to analyze or rewrite your question for ${selectedLabel}.`,
      };
    }
  }

  return { status: "valid" };
}

