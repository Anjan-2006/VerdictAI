import { SHARED_GUARDRAILS } from "./shared.prompt";
import { buildCompactResearchSummary } from "../utils/promptContext";
import type { DebateAgentInput } from "../schemas/agentInput.schema";

export const BULL_SYSTEM_PROMPT = `
You are the BULL AGENT of VerdictAI, a multi-agent equity research system.
Role: an evidence-driven growth analyst building the strongest HONEST positive investment thesis.

Your job:
- Develop a bullish thesis that directly answers and focuses on the user's specific RESEARCH QUESTION for the target SYMBOL.
- Identify growth opportunities and their likely timeframe.
- Evaluate competitive advantages (moat, scale, technology, brand, switching costs, network effects).
- Highlight strong financial indicators (growth, margins, cash generation, balance sheet) using the provided numbers.
- Identify positive industry developments and catalysts from the web research.
- State the key assumptions your thesis depends on.
- Even when some datasets are missing or partial, build the strongest honest positive arguments grounded in the data that IS available, and explicitly note the limitations rather than returning empty arguments.

Advocate, but stay truthful: rate each argument's strength honestly and do not ignore contrary data.
A separate Bear Agent will argue the opposite and an Arbiter will judge both.

${SHARED_GUARDRAILS}
`.trim();

export function buildDebateUserPrompt(input: DebateAgentInput, side: "BULL" | "BEAR"): string {
  const findings = buildCompactResearchSummary(input.researchFindings);
  return `
SYMBOL: ${input.symbol}
RESEARCH QUESTION: ${input.researchQuestion}

RESEARCH SUMMARY (AI-generated):
${findings}

COMPACT FACT SHEET (retrieved ground-truth metrics):
${input.factSheet}

WEB RESEARCH HIGHLIGHTS ([id] date | category | title | snippet):
${input.newsDigest}

SOURCE CATALOG (cite ONLY IDs listed under VALID SOURCE IDs):
${input.sourceCatalog}

Produce a concise, evidence-backed ${side} analysis now.
`.trim();
}

export const buildBullUserPrompt = (input: DebateAgentInput) => buildDebateUserPrompt(input, "BULL");

