import { z } from "zod";

/**
 * Zod schemas for agent OUTPUTS. These are sent to the LLM as the tool/JSON schema
 * and used to validate the response. Fields are intentionally non-nullable and
 * mostly flat because that is what Groq tool calling handles most reliably.
 *
 * `sourceIds` must reference ids from the provided source catalog
 * (F* = retrieved financial dataset, S* = web search result). Unknown ids are
 * stripped after validation so no fabricated citation can reach the report.
 */

const sourceIds = z
  .array(z.string())
  .describe('Citation ids from the SOURCE CATALOG supporting this item, e.g. ["F3","S2"]. Use [] if none.');

const level3 = z.enum(["low", "medium", "high"]);

// ---------------------------------------------------------------- Research Agent
export const researchFindingsSchema = z.object({
  companyOverview: z.string().describe("2-4 sentence overview of what the company does, grounded in the profile data"),
  businessModel: z.string().describe("How the company makes money and its main segments/markets, if known"),
  financialPerformance: z.object({
    summary: z.string(),
    revenueTrend: z.string().describe("Revenue level and growth trend using the provided figures"),
    profitability: z.string().describe("Margins and earnings trend using the provided figures"),
    balanceSheet: z.string().describe("Debt, cash and liquidity position"),
    cashFlow: z.string().describe("Operating and free cash flow trend"),
  }),
  stockPerformance: z.string().describe("Price performance, 52-week range and volatility using the provided statistics"),
  importantMetrics: z
    .array(
      z.object({
        name: z.string(),
        value: z.string().describe("Value exactly as given in the FACT SHEET, or 'UNAVAILABLE'"),
        period: z.string().describe("Fiscal year / date the value refers to"),
        interpretation: z.string(),
        sourceIds,
      }),
    )
    .describe("4-10 most decision-relevant metrics"),
  recentDevelopments: z
    .array(
      z.object({
        title: z.string(),
        summary: z.string(),
        date: z.string().describe("Publication date from the source, or 'unknown'"),
        significance: level3,
        sourceIds,
      }),
    )
    .describe("Material recent developments taken only from the WEB RESEARCH"),
  keyFindings: z
    .array(
      z.object({
        finding: z.string(),
        category: z.enum(["financial", "market", "business", "competition", "risk", "opportunity", "other"]),
        sourceIds,
      }),
    )
    .describe("5-10 key findings relevant to the research question"),
  questionRelevance: z.string().describe("Initial, evidence-based observations on the user's research question"),
  dataGaps: z.array(z.string()).describe("Important data that was UNAVAILABLE or missing"),
});
export type ResearchFindings = z.infer<typeof researchFindingsSchema>;

// ---------------------------------------------------------------- Bull Agent
export const bullAnalysisSchema = z.object({
  thesis: z.string().describe("The core bullish investment thesis in 2-4 sentences"),
  bullishArguments: z
    .array(z.object({ argument: z.string(), reasoning: z.string(), strength: z.enum(["strong", "moderate", "weak"]), sourceIds }))
    .describe("3-6 bullish arguments"),
  growthOpportunities: z.array(
    z.object({ opportunity: z.string(), description: z.string(), timeframe: z.enum(["near_term", "medium_term", "long_term"]), sourceIds }),
  ),
  competitiveAdvantages: z.array(z.object({ advantage: z.string(), description: z.string(), sourceIds })),
  financialStrengths: z.array(z.object({ metric: z.string(), observation: z.string(), sourceIds })),
  upsideFactors: z.array(z.string()).describe("Catalysts or scenarios that could drive upside"),
  keyAssumptions: z.array(z.string()).describe("Assumptions the bull case depends on"),
});
export type BullAnalysis = z.infer<typeof bullAnalysisSchema>;

// ---------------------------------------------------------------- Bear Agent
export const bearAnalysisSchema = z.object({
  thesis: z.string().describe("The core bearish investment thesis in 2-4 sentences"),
  bearishArguments: z
    .array(z.object({ argument: z.string(), reasoning: z.string(), severity: level3, sourceIds }))
    .describe("3-6 bearish arguments"),
  financialWeaknesses: z.array(z.object({ metric: z.string(), observation: z.string(), sourceIds })),
  competitiveThreats: z.array(z.object({ threat: z.string(), description: z.string(), sourceIds })),
  marketRisks: z.array(z.object({ risk: z.string(), description: z.string(), likelihood: level3, sourceIds })),
  downsideFactors: z.array(z.string()).describe("Scenarios that could drive downside"),
  challengedAssumptions: z
    .array(z.object({ assumption: z.string(), challenge: z.string() }))
    .describe("Common bullish assumptions / optimistic narratives and why they may not hold"),
});
export type BearAnalysis = z.infer<typeof bearAnalysisSchema>;

// ---------------------------------------------------------------- Arbiter Agent
const keyArgument = z.object({ argument: z.string(), whyItMatters: z.string(), sourceIds });

export const arbiterAnalysisSchema = z.object({
  overallAssessment: z.string().describe("Independent 3-5 sentence assessment of the company's investment profile"),
  strongestBullishArgument: keyArgument,
  strongestBearishArgument: keyArgument,
  conflictingClaims: z
    .array(z.object({ topic: z.string(), bullView: z.string(), bearView: z.string(), evaluation: z.string().describe("Which view the evidence better supports and why") }))
    .describe("Points where the bull and bear analyses disagree"),
  evidenceQuality: z.string().describe("Assessment of data completeness/quality and how it limits conclusions"),
  importantRisks: z.array(z.string()),
  keyFactorsToMonitor: z.array(z.object({ factor: z.string(), why: z.string() })),
  answerToResearchQuestion: z.string().describe("Direct, balanced answer to the user's research question"),
  balancedConclusion: z.string().describe("Final balanced conclusion. Not a buy/sell recommendation."),
  overallStance: z
    .enum(["positive", "cautiously_positive", "neutral", "cautiously_negative", "negative", "insufficient_data"])
    .describe("Balance of evidence - NOT a trading recommendation"),
  confidence: z.object({
    level: level3,
    score: z.number().min(0).max(100).describe("0-100 confidence in this assessment"),
    explanation: z.string(),
  }),
});
export type ArbiterAnalysis = z.infer<typeof arbiterAnalysisSchema>;

