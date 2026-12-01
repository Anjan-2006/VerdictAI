/**
 * Curated list of supported Indian (NSE) and US (NASDAQ/NYSE) public companies
 * for the New Analysis company autocomplete selector.
 */

export interface CuratedCompany {
  symbol: string;
  name: string;
  exchange: "NSE" | "NASDAQ" | "NYSE" | "TSE";
  market: "IN" | "US" | "OTHER";
  domain: string;
}

export const CURATED_COMPANIES: CuratedCompany[] = [
  // Indian (NSE)
  { symbol: "TCS.NS", name: "Tata Consultancy Services", exchange: "NSE", market: "IN", domain: "tcs.com" },
  { symbol: "RELIANCE.NS", name: "Reliance Industries", exchange: "NSE", market: "IN", domain: "ril.com" },
  { symbol: "INFY.NS", name: "Infosys", exchange: "NSE", market: "IN", domain: "infosys.com" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank", exchange: "NSE", market: "IN", domain: "hdfcbank.com" },
  { symbol: "ICICIBANK.NS", name: "ICICI Bank", exchange: "NSE", market: "IN", domain: "icicibank.com" },
  { symbol: "WIPRO.NS", name: "Wipro", exchange: "NSE", market: "IN", domain: "wipro.com" },
  { symbol: "ITC.NS", name: "ITC Limited", exchange: "NSE", market: "IN", domain: "itcportal.com" },
  { symbol: "TMPV.NS", name: "Tata Motors Passenger Vehicles", exchange: "NSE", market: "IN", domain: "tatamotors.com" },
  { symbol: "TMCV.NS", name: "Tata Motors (Commercial Vehicles)", exchange: "NSE", market: "IN", domain: "tatamotors.com" },
  { symbol: "SBIN.NS", name: "State Bank of India", exchange: "NSE", market: "IN", domain: "sbi.co.in" },
  { symbol: "BHARTIARTL.NS", name: "Bharti Airtel", exchange: "NSE", market: "IN", domain: "airtel.in" },
  { symbol: "HCLTECH.NS", name: "HCL Technologies", exchange: "NSE", market: "IN", domain: "hcltech.com" },
  { symbol: "LT.NS", name: "Larsen & Toubro", exchange: "NSE", market: "IN", domain: "larsentoubro.com" },

  // US (NASDAQ / NYSE)
  { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", market: "US", domain: "nvidia.com" },
  { symbol: "AAPL", name: "Apple", exchange: "NASDAQ", market: "US", domain: "apple.com" },
  { symbol: "MSFT", name: "Microsoft", exchange: "NASDAQ", market: "US", domain: "microsoft.com" },
  { symbol: "AMZN", name: "Amazon", exchange: "NASDAQ", market: "US", domain: "amazon.com" },
  { symbol: "GOOGL", name: "Alphabet", exchange: "NASDAQ", market: "US", domain: "abc.xyz" },
  { symbol: "META", name: "Meta Platforms", exchange: "NASDAQ", market: "US", domain: "meta.com" },
  { symbol: "TSLA", name: "Tesla", exchange: "NASDAQ", market: "US", domain: "tesla.com" },
  { symbol: "AMD", name: "Advanced Micro Devices", exchange: "NASDAQ", market: "US", domain: "amd.com" },
  { symbol: "NFLX", name: "Netflix", exchange: "NASDAQ", market: "US", domain: "netflix.com" },
  { symbol: "BRK-B", name: "Berkshire Hathaway", exchange: "NYSE", market: "US", domain: "berkshirehathaway.com" },
  { symbol: "JPM", name: "JPMorgan Chase", exchange: "NYSE", market: "US", domain: "jpmorganchase.com" },
  { symbol: "V", name: "Visa", exchange: "NYSE", market: "US", domain: "visa.com" },

  // International
  { symbol: "7203.T", name: "Toyota Motor", exchange: "TSE", market: "OTHER", domain: "global.toyota" },
];

export function findCuratedCompany(symbol: string): CuratedCompany | undefined {
  const norm = symbol.trim().toUpperCase();
  return CURATED_COMPANIES.find((c) => c.symbol.toUpperCase() === norm);
}

export function searchCuratedCompanies(query: string): CuratedCompany[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return CURATED_COMPANIES.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.symbol.toLowerCase().includes(q) ||
      c.exchange.toLowerCase().includes(q),
  ).sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(q) || a.symbol.toLowerCase().startsWith(q);
    const bStarts = b.name.toLowerCase().startsWith(q) || b.symbol.toLowerCase().startsWith(q);
    if (aStarts && !bStarts) return -1;
    if (!aStarts && bStarts) return 1;
    return a.name.localeCompare(b.name);
  });
}

