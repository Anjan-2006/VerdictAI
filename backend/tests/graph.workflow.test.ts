import { describe, expect, it } from "vitest";
import { createResearchGraph, runResearchWorkflow } from "../src/graph/research.graph";
import type { GraphDependencies } from "../src/graph/nodes";
import type { ArbiterAnalysis, BearAnalysis, BullAnalysis, ResearchFindings } from "../src/schemas/agent.schema";
import type { ResearchContext } from "../src/types/financial.types";

function makeContext(symbol = "NVDA"): ResearchContext {
  const now = new Date().toISOString();
  const meta = { provider: "Financial Modeling Prep" as const, endpoint: "https://financialmodelingprep.com/stable/profile?symbol=NVDA", retrievedAt: now };
  return {
    symbol,
    researchQuestion: "Is growth sustainable?",
    companyProfile: {
      status: "available",
      data: {
        symbol,
        companyName: "NVIDIA Corporation",
        exchange: "NASDAQ",
        currency: "USD",
        sector: "Technology",
        industry: "Semiconductors",
        country: "US",
        ceo: "Jensen Huang",
        website: "https://nvidia.com",
        description: "Designs GPUs and accelerated computing platforms.",
        fullTimeEmployees: 30000,
        ipoDate: "1999-01-22",
        marketCap: 3_000_000_000_000,
        beta: 1.6,
        image: null,
        isEtf: false,
        isActivelyTrading: true,
      },
      source: meta,
    },
    financialData: {
      incomeStatements: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      balanceSheets: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      cashFlowStatements: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      keyMetrics: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      ratios: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      derived: {
        latestFiscalYear: null,
        revenueGrowthYoY: null,
        revenueCagr: null,
        revenueCagrYears: null,
        netIncomeGrowthYoY: null,
        grossMargin: null,
        operatingMargin: null,
        netMargin: null,
        freeCashFlowMargin: null,
        debtToEquity: null,
        netDebt: null,
        currentRatio: null,
      },
    },
    stockData: {
      quote: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      history: { status: "unavailable", data: null, reason: "test fixture", source: meta },
      performance: null,
    },
    webResearch: {
      queries: [],
      results: [
        {
          id: "S1",
          title: "NVIDIA reports record data center demand",
          url: "https://example.com/nvda-news",
          snippet: "Data center demand remains elevated across hyperscalers.",
          publishedDate: "2026-11-01",
          score: 0.95,
          category: "news",
          query: "NVDA news",
        },
      ],
      retrievedAt: now,
    },
    sources: [
      { id: "F1", type: "financial_data", title: "Company profile - NVDA", url: meta.endpoint, provider: "Financial Modeling Prep", publishedDate: null, retrievedAt: now },
      { id: "S1", type: "web", title: "NVIDIA reports record data center demand", url: "https://example.com/nvda-news", provider: "Tavily", publishedDate: "2026-11-01", retrievedAt: now },
    ],
    dataAvailability: { companyProfile: "available", webResearch: "available" },
    warnings: [],
  };
}

const sampleResearch: ResearchFindings = {
  companyOverview: "NVIDIA designs GPUs and AI infrastructure.",
  businessModel: "Hardware accelerators paired with CUDA software.",
  financialPerformance: {
    summary: "Statements unavailable in fixture.",
    revenueTrend: "UNAVAILABLE",
    profitability: "UNAVAILABLE",
    balanceSheet: "UNAVAILABLE",
    cashFlow: "UNAVAILABLE",
  },
  stockPerformance: "UNAVAILABLE",
  importantMetrics: [{ name: "Market Cap", value: "3.00T", period: "latest", interpretation: "Mega-cap leader", sourceIds: ["F1"] }],
  recentDevelopments: [{ title: "Data center demand", summary: "Hyperscaler demand stays high.", date: "2026-11-01", significance: "high", sourceIds: ["S1"] }],
  keyFindings: [{ finding: "Strong AI demand", category: "market", sourceIds: ["S1"] }],
  questionRelevance: "Demand is strong but statements are needed to assess margins.",
  dataGaps: ["Annual statements unavailable"],
};

const sampleBull: BullAnalysis = {
  thesis: "Dominant AI infrastructure platform with deep software moat.",
  bullishArguments: [{ argument: "CUDA ecosystem lock-in", reasoning: "High switching costs.", strength: "strong", sourceIds: ["F1"] }],
  growthOpportunities: [{ opportunity: "Enterprise AI", description: "Broadening beyond hyperscalers.", timeframe: "medium_term", sourceIds: ["S1"] }],
  competitiveAdvantages: [{ advantage: "Full-stack platform", description: "Hardware + software.", sourceIds: ["F1"] }],
  financialStrengths: [{ metric: "Market Cap", observation: "3.00T reflects scale.", sourceIds: ["F1"] }],
  upsideFactors: ["Continued hyperscaler capex"],
  keyAssumptions: ["AI capex stays elevated"],
};

const sampleBear: BearAnalysis = {
  thesis: "Cyclical capex and customer concentration create downside risk.",
  bearishArguments: [{ argument: "Hyperscaler concentration", reasoning: "A pullback in capex would hit revenue.", severity: "high", sourceIds: ["S1"] }],
  financialWeaknesses: [{ metric: "Statements", observation: "Incomplete data in fixture.", sourceIds: [] }],
  competitiveThreats: [{ threat: "Custom ASICs", description: "Cloud providers building in-house chips.", sourceIds: [] }],
  marketRisks: [{ risk: "Capex cycle", description: "Hardware cycles can reverse quickly.", likelihood: "medium", sourceIds: ["S1"] }],
  downsideFactors: ["Slowing cloud AI spending"],
  challengedAssumptions: [{ assumption: "Perpetual demand growth", challenge: "Capex digestion periods are common." }],
};

const sampleArbiter: ArbiterAnalysis = {
  overallAssessment: "Strong leadership balanced by cyclical capex risk.",
  strongestBullishArgument: { argument: "CUDA ecosystem lock-in", whyItMatters: "Sustains pricing power.", sourceIds: ["F1"] },
  strongestBearishArgument: { argument: "Hyperscaler concentration", whyItMatters: "Creates cyclical revenue risk.", sourceIds: ["S1"] },
  conflictingClaims: [{ topic: "Durability of demand", bullView: "Secular expansion", bearView: "Cyclical capex peak", evaluation: "Evidence supports strong current demand; long-term durability remains uncertain." }],
  evidenceQuality: "Moderate: profile and news available, financial statements missing.",
  importantRisks: ["Customer concentration", "Custom silicon competition"],
  keyFactorsToMonitor: [{ factor: "Hyperscaler capex guidance", why: "Leading indicator of demand." }],
  answerToResearchQuestion: "Growth is supported by current demand, but sustainability depends on AI ROI and capex cycles.",
  balancedConclusion: "Compelling platform with meaningful cyclical risk; not financial advice.",
  overallStance: "cautiously_positive",
  confidence: { level: "medium", score: 58, explanation: "Reduced due to missing financial statements." },
};

const meta = (agent: string) => ({
  agent,
  model: "openai/gpt-oss-20b",
  method: "tool_calling",
  status: "completed" as const,
  durationMs: 10,
  retryCount: 0,
  tokenUsage: { promptTokens: 100, completionTokens: 50, reasoningTokens: 10, totalTokens: 150 },
  removedCitations: [],
  completedAt: new Date().toISOString(),
});

describe("LangGraph multi-agent workflow", () => {
  it("runs Research -> parallel Bull & Bear -> Arbiter -> Final Report", async () => {
    const timeline: string[] = [];

    const deps: GraphDependencies = {
      buildContext: async (symbol) => {
        timeline.push("collect_data");
        return makeContext(symbol);
      },
      researchAgent: {
        run: async () => {
          timeline.push("research");
          return { output: sampleResearch, meta: meta("research_findings") };
        },
      },
      bullAgent: {
        run: async () => {
          timeline.push("bull:start");
          await new Promise((r) => setTimeout(r, 30));
          timeline.push("bull:end");
          return { output: sampleBull, meta: meta("bull_analysis") };
        },
      },
      bearAgent: {
        run: async () => {
          timeline.push("bear:start");
          await new Promise((r) => setTimeout(r, 30));
          timeline.push("bear:end");
          return { output: sampleBear, meta: meta("bear_analysis") };
        },
      },
      arbiterAgent: {
        run: async (input) => {
          timeline.push("arbiter");
          // Arbiter must receive both bull and bear outputs
          expect(input.bullAnalysis).toEqual(sampleBull);
          expect(input.bearAnalysis).toEqual(sampleBear);
          return { output: sampleArbiter, meta: meta("arbiter_analysis") };
        },
      },
    };

    const graph = createResearchGraph(deps);
    const state = await runResearchWorkflow({ symbol: "NVDA", researchQuestion: "Is growth sustainable?" }, { graph });

    expect(state.executionStatus).toBe("completed");
    expect(state.errors).toEqual([]);
    expect(state.finalReport?.symbol).toBe("NVDA");
    expect(state.finalReport?.status).toBe("completed");
    expect(state.finalReport?.companyOverview.facts?.companyName).toBe("NVIDIA Corporation");
    expect(state.finalReport?.arbiterAnalysis.data?.overallStance).toBe("cautiously_positive");
    expect(state.finalReport?.sources.find((s) => s.id === "F1")?.cited).toBe(true);

    // Ordering guarantees: research before bull/bear; both bull & bear start before either finishes; arbiter after both finish.
    expect(timeline.indexOf("collect_data")).toBe(0);
    expect(timeline.indexOf("research")).toBe(1);
    expect(Math.max(timeline.indexOf("bull:start"), timeline.indexOf("bear:start"))).toBeLessThan(
      Math.min(timeline.indexOf("bull:end"), timeline.indexOf("bear:end")),
    );
    expect(timeline.indexOf("arbiter")).toBeGreaterThan(timeline.indexOf("bull:end"));
    expect(timeline.indexOf("arbiter")).toBeGreaterThan(timeline.indexOf("bear:end"));
  });

  it("skips Arbiter and marks workflow completed_with_errors when either Bull or Bear fails", async () => {
    let arbiterCalled = false;
    const deps: GraphDependencies = {
      buildContext: async (symbol) => makeContext(symbol),
      researchAgent: { run: async () => ({ output: sampleResearch, meta: meta("research_findings") }) },
      bullAgent: {
        run: async () => {
          throw new Error("Simulated malformed Groq response");
        },
      },
      bearAgent: { run: async () => ({ output: sampleBear, meta: meta("bear_analysis") }) },
      arbiterAgent: {
        run: async () => {
          arbiterCalled = true;
          return { output: sampleArbiter, meta: meta("arbiter_analysis") };
        },
      },
    };

    const graph = createResearchGraph(deps);
    const state = await runResearchWorkflow({ symbol: "NVDA", researchQuestion: "Is growth sustainable?" }, { graph });

    expect(arbiterCalled).toBe(false);
    expect(state.executionStatus).toBe("completed_with_errors");
    expect(state.finalReport?.status).toBe("completed_with_errors");
    expect(state.errors.some((e) => e.node === "bull_agent")).toBe(true);
    expect(state.errors.some((e) => e.node === "arbiter_agent")).toBe(true);
    expect(state.finalReport?.bullAnalysis.status).toBe("failed");
    expect(state.finalReport?.bearAnalysis.status).toBe("completed");
    expect(state.finalReport?.arbiterAnalysis.status).toBe("skipped");
    expect(state.finalReport?.workflowSummary.successfulAgents).toBe(2);
    expect(state.finalReport?.workflowSummary.failedAgents).toBe(1);
    expect(state.finalReport?.workflowSummary.skippedAgents).toBe(1);
    expect(state.finalReport?.workflowSummary.totalTokens.totalTokens).toBe(300);
  });

  it("skips agents and produces a failed report if data collection fails", async () => {
    let agentCalled = false;
    const deps: GraphDependencies = {
      buildContext: async () => {
        throw new Error("FMP unreachable");
      },
      researchAgent: {
        run: async () => {
          agentCalled = true;
          return { output: sampleResearch, meta: meta("research_findings") };
        },
      },
      bullAgent: { run: async () => ({ output: sampleBull, meta: meta("bull_analysis") }) },
      bearAgent: { run: async () => ({ output: sampleBear, meta: meta("bear_analysis") }) },
      arbiterAgent: { run: async () => ({ output: sampleArbiter, meta: meta("arbiter_analysis") }) },
    };

    const graph = createResearchGraph(deps);
    const state = await runResearchWorkflow({ symbol: "NVDA", researchQuestion: "Is growth sustainable?" }, { graph });

    expect(agentCalled).toBe(false);
    expect(state.executionStatus).toBe("failed");
    expect(state.finalReport?.status).toBe("failed");
    expect(state.errors[0].node).toBe("collect_data");
  });
});

