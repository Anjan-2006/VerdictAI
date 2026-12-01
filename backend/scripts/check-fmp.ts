/**
 * FMP integration check:  npm run check:fmp -- NVDA
 * Requires FMP_API_KEY. Uses ~9 FMP requests of the daily quota.
 */
import { getCompanyProfile, getFinancialData, getStockData, searchSymbol } from "../src/services/financial.service";

async function main() {
  const symbol = (process.argv[2] ?? "AAPL").toUpperCase();
  console.log(`Checking FMP for ${symbol}...\n`);

  const profile = await getCompanyProfile(symbol);
  console.log("profile:", profile.status, profile.reason ?? "", profile.data ? { name: profile.data.companyName, sector: profile.data.sector, marketCap: profile.data.marketCap } : "");

  const stock = await getStockData(symbol);
  console.log("quote:", stock.quote.status, stock.quote.reason ?? "", stock.quote.data?.price ?? "");
  console.log("history:", stock.history.status, stock.history.reason ?? "", `${stock.history.data?.length ?? 0} points`);
  console.log("performance:", stock.performance);

  const fin = await getFinancialData(symbol);
  for (const key of ["incomeStatements", "balanceSheets", "cashFlowStatements", "keyMetrics", "ratios"] as const) {
    const ds = fin[key];
    console.log(`${key}:`, ds.status, ds.reason ?? "", `${ds.data?.length ?? 0} records`);
  }
  console.log("latest income statement:", fin.incomeStatements.data?.[0]);
  console.log("derived metrics:", fin.derived);

  try {
    const hits = await searchSymbol(symbol, 3);
    console.log("search-symbol:", hits);
  } catch (err) {
    console.log("search-symbol: unavailable -", err instanceof Error ? err.message : err);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("FMP check FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

