/**
 * Independent agent test runner:
 *   npm run check:agents -- NVDA "Is NVIDIA's growth sustainable?"
 *
 * Fetches real FMP + Tavily data once, then runs each of the four agents
 * independently in sequence and prints their validated outputs & timings.
 * Requires GROQ_API_KEY, FMP_API_KEY, TAVILY_API_KEY in .env.
 */
import { arbiterAgent, bearAgent, bullAgent, researchAgent } from "../src/agents";
import { buildResearchContext } from "../src/services/company.service";
import { buildDataGapsNote, buildFactSheet, buildNewsDigest, buildSourceCatalog } from "../src/utils/promptContext";

async function main() {
  const symbol = (process.argv[2] ?? "NVDA").toUpperCase();
  const question = process.argv[3] ?? `Is ${symbol}'s current growth trajectory sustainable?`;

  console.log(`\n[1/5] Collecting real FMP + Tavily context for ${symbol}...`);
  const ctx = await buildResearchContext(symbol, question);
  const factSheet = buildFactSheet(ctx);
  const newsDigestFull = buildNewsDigest(ctx.webResearch.results, 400, 20);
  const newsDigestShort = buildNewsDigest(ctx.webResearch.results, 160, 12);
  const sourceCatalog = buildSourceCatalog(ctx.sources);
  const dataGaps = buildDataGapsNote(ctx);
  const validSourceIds = ctx.sources.map((s) => s.id);

  console.log(`Context ready: ${ctx.sources.length} sources, warnings=${ctx.warnings.length}`);

  console.log("\n[2/5] Running Research Agent...");
  const research = await researchAgent.run({
    symbol,
    researchQuestion: question,
    factSheet,
    newsDigest: newsDigestFull,
    dataGaps,
    sourceCatalog,
    validSourceIds,
  });
  console.log("Research Agent OK:", research.meta);

  console.log("\n[3/5] Running Bull Agent...");
  const bull = await bullAgent.run({
    symbol,
    researchQuestion: question,
    factSheet,
    newsDigest: newsDigestShort,
    sourceCatalog,
    validSourceIds,
    researchFindings: research.output,
  });
  console.log("Bull Agent OK:", bull.meta);

  console.log("\n[4/5] Running Bear Agent...");
  const bear = await bearAgent.run({
    symbol,
    researchQuestion: question,
    factSheet,
    newsDigest: newsDigestShort,
    sourceCatalog,
    validSourceIds,
    researchFindings: research.output,
  });
  console.log("Bear Agent OK:", bear.meta);

  console.log("\n[5/5] Running Arbiter Agent...");
  const arbiter = await arbiterAgent.run({
    symbol,
    researchQuestion: question,
    factSheet,
    sourceCatalog,
    validSourceIds,
    researchFindings: research.output,
    bullAnalysis: bull.output,
    bearAnalysis: bear.output,
  });
  console.log("Arbiter Agent OK:", arbiter.meta);
  console.log("\nArbiter Conclusion:\n", JSON.stringify(arbiter.output, null, 2));
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Agent check FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

