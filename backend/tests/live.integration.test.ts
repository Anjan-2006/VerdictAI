import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { checkGroqConnectivity } from "../src/config/groq";
import { getCompanyProfile, getFinancialData } from "../src/services/financial.service";
import { gatherCompanyResearch } from "../src/services/news.service";
import { runResearchWorkflow } from "../src/graph/research.graph";

dotenv.config({ quiet: true });

const hasRealKeys =
  Boolean(process.env.GROQ_API_KEY && !process.env.GROQ_API_KEY.startsWith("test-")) &&
  Boolean(process.env.FMP_API_KEY && !process.env.FMP_API_KEY.startsWith("test-")) &&
  Boolean(process.env.TAVILY_API_KEY && !process.env.TAVILY_API_KEY.startsWith("test-"));

/**
 * Live end-to-end integration tests against real Groq, FMP, and Tavily APIs.
 * Run with:  npm run test:integration
 * Skipped automatically when real API keys are not configured in `.env`.
 */
describe.skipIf(!hasRealKeys)("Live external API integration (Groq + FMP + Tavily)", () => {
  it("connects to Groq LLM", async () => {
    const res = await checkGroqConnectivity();
    expect(res.reply.toLowerCase()).toContain("pong");
  });

  it("retrieves real FMP profile and financial statements for AAPL", async () => {
    const profile = await getCompanyProfile("AAPL");
    expect(profile.status).toBe("available");
    expect(profile.data?.companyName).toBeTruthy();

    const fin = await getFinancialData("AAPL");
    expect(fin.incomeStatements.status).toBe("available");
    expect(fin.incomeStatements.data?.length).toBeGreaterThan(0);
  });

  it("retrieves real Tavily search results for AAPL", async () => {
    const web = await gatherCompanyResearch("AAPL", "Apple", "Is services growth accelerating?");
    expect(web.results.length).toBeGreaterThan(0);
    expect(web.results[0].url).toMatch(/^https?:\/\//);
  });

  it("runs the full LangGraph workflow end to end for AAPL", async () => {
    const state = await runResearchWorkflow({
      symbol: "AAPL",
      researchQuestion: "Is Apple's services growth offsetting hardware cyclicality?",
    });
    expect(["completed", "completed_with_errors"]).toContain(state.executionStatus);
    expect(state.finalReport?.arbiterAnalysis.status).toBe("completed");
    expect(state.finalReport?.sources.length).toBeGreaterThan(0);
  });
});

