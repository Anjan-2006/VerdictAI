/**
 * Tavily integration check:  npm run check:tavily -- NVDA "NVIDIA" "Is growth sustainable?"
 * Requires TAVILY_API_KEY. Uses ~5 Tavily credits.
 */
import { gatherCompanyResearch } from "../src/services/news.service";

async function main() {
  const symbol = (process.argv[2] ?? "AAPL").toUpperCase();
  const name = process.argv[3] ?? symbol;
  const question = process.argv[4] ?? "";

  const research = await gatherCompanyResearch(symbol, name, question);
  console.log("queries:", research.queries);
  for (const r of research.results) {
    console.log(`\n[${r.id}] (${r.category}) ${r.title}\n  ${r.url}\n  date=${r.publishedDate ?? "n/a"} score=${r.score ?? "n/a"}\n  ${r.snippet.slice(0, 160)}`);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Tavily check FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

