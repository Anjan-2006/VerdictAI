/**
 * End-to-end LangGraph workflow runner (no MongoDB required):
 *   npm run check:workflow -- NVDA "Is NVIDIA's growth sustainable?"
 *
 * Requires GROQ_API_KEY, FMP_API_KEY, TAVILY_API_KEY in .env.
 */
import { runResearchWorkflow } from "../src/graph/research.graph";

async function main() {
  const symbol = (process.argv[2] ?? "NVDA").toUpperCase();
  const researchQuestion = process.argv[3] ?? `Is ${symbol}'s growth sustainable?`;

  console.log(`Running full LangGraph workflow for ${symbol}...\n`);
  const state = await runResearchWorkflow(
    { symbol, researchQuestion },
    {
      onProgress: ({ node, update }) => {
        console.log(`  -> node finished: ${node} (${update.nodeStatus?.[node] ?? "unknown"})`);
      },
    },
  );

  console.log("\nExecution status:", state.executionStatus);
  console.log("Errors:", state.errors);
  console.log("\nFinal report summary:", {
    symbol: state.finalReport?.symbol,
    companyName: state.finalReport?.companyName,
    status: state.finalReport?.status,
    sourcesCount: state.finalReport?.sources.length,
    arbiterStance: state.finalReport?.arbiterAnalysis.data?.overallStance,
    arbiterConfidence: state.finalReport?.arbiterAnalysis.data?.confidence,
  });
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Workflow check FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

