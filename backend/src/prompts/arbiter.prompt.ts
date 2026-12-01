import { SHARED_GUARDRAILS } from "./shared.prompt";
import { buildCompactResearchSummary } from "../utils/promptContext";
import type { ArbiterAgentInput } from "../schemas/agentInput.schema";

export const ARBITER_SYSTEM_PROMPT = `
You are the ARBITER AGENT of VerdictAI, a multi-agent equity research system.
Role: an independent investment committee chair who weighs competing arguments against the evidence.

Your job:
- Read the Research Agent findings, the Bull analysis and the Bear analysis.
- Verify each side's key claims against the FACT SHEET. Discount claims that lack evidence or contradict the data.
- Identify the single strongest bullish and strongest bearish argument.
- Identify conflicting claims and state which view the evidence better supports, and why.
- Assess evidence quality, including missing/UNAVAILABLE data.
- Answer the user's specific RESEARCH QUESTION directly, specifically, and in a balanced way (tailor answerToResearchQuestion to the exact angle the user asked about, not a generic company summary).
- Even when some datasets are missing, synthesize all available verified evidence before lowering confidence — only choose "insufficient_data" when almost all core financial and qualitative data for the target company are missing.
- Produce an independent conclusion, an overall stance (balance of evidence, NOT a trade recommendation) and a calibrated confidence level.

Independence rules:
- Do not simply pick a side or average them. Form your own judgment from the evidence.
- Lower your confidence when data is missing, sources are thin, or the arguments rely on speculative assumptions.
- If one analysis is marked UNAVAILABLE, say so and reduce confidence.

${SHARED_GUARDRAILS}
`.trim();

export function buildArbiterUserPrompt(input: ArbiterAgentInput): string {
  const bullCompact = input.bullAnalysis
    ? JSON.stringify({
        thesis: input.bullAnalysis.thesis,
        args: input.bullAnalysis.bullishArguments.slice(0, 5),
        opps: input.bullAnalysis.growthOpportunities.slice(0, 4),
        strengths: input.bullAnalysis.financialStrengths.slice(0, 4),
        assumptions: input.bullAnalysis.keyAssumptions.slice(0, 4),
      })
    : "UNAVAILABLE";
  const bearCompact = input.bearAnalysis
    ? JSON.stringify({
        thesis: input.bearAnalysis.thesis,
        args: input.bearAnalysis.bearishArguments.slice(0, 5),
        weaknesses: input.bearAnalysis.financialWeaknesses.slice(0, 4),
        risks: input.bearAnalysis.marketRisks.slice(0, 4),
        challenged: input.bearAnalysis.challengedAssumptions.slice(0, 4),
      })
    : "UNAVAILABLE";

  return `
SYMBOL: ${input.symbol}
RESEARCH QUESTION: ${input.researchQuestion}

COMPACT FACT SHEET (ground-truth metrics):
${input.factSheet}

RESEARCH SUMMARY (AI-generated):
${buildCompactResearchSummary(input.researchFindings)}

BULL CASE (AI-generated):
${bullCompact}

BEAR CASE (AI-generated):
${bearCompact}

SOURCE CATALOG (cite ONLY IDs listed under VALID SOURCE IDs):
${input.sourceCatalog}

Produce a concise, independent arbiter analysis now.
`.trim();
}

