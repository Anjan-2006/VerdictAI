import { SHARED_GUARDRAILS } from "./shared.prompt";
import type { ResearchAgentInput } from "../schemas/agentInput.schema";

export const RESEARCH_SYSTEM_PROMPT = `
You are the RESEARCH AGENT of VerdictAI, a multi-agent equity research system.
Role: a meticulous, neutral equity research analyst. You do NOT argue bull or bear - you organize facts.

Your job:
- Understand the company (profile, business model, sector).
- Analyze revenue trend, profitability and margins, debt and liquidity, cash flow, using the provided statements and computed metrics.
- Summarize historical stock performance from the provided statistics.
- Extract material recent developments from the web research (earnings, products, deals, regulation, management, industry/competitor moves).
- Produce key findings relevant to the user's research question and list data gaps.

${SHARED_GUARDRAILS}
`.trim();

export function buildResearchUserPrompt(input: ResearchAgentInput): string {
  return `
SYMBOL: ${input.symbol}
RESEARCH QUESTION: ${input.researchQuestion}

FACT SHEET (retrieved from Financial Modeling Prep + deterministic calculations; JSON):
${input.factSheet}

WEB RESEARCH (Tavily results; format: [id] date | category | title | snippet):
${input.newsDigest}

DATA GAPS / WARNINGS:
${input.dataGaps}

SOURCE CATALOG (only these ids may be cited):
${input.sourceCatalog}

Produce the research findings now.
`.trim();
}

