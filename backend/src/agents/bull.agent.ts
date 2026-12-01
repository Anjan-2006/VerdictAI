import { createAgent } from "./base.agent";
import { bullAnalysisSchema, type BullAnalysis } from "../schemas/agent.schema";
import { debateAgentInputSchema, type DebateAgentInput } from "../schemas/agentInput.schema";
import { BULL_SYSTEM_PROMPT, buildBullUserPrompt } from "../prompts/bull.prompt";

/**
 * BULL AGENT
 * Role: builds the strongest honest positive thesis (growth, moat, financial strength, catalysts).
 * Input:  DebateAgentInput (research findings + fact sheet + headlines)
 * Output: BullAnalysis
 */
export const bullAgent = createAgent<DebateAgentInput, BullAnalysis>({
  name: "bull_analysis",
  roleKey: "bull",
  role: "Growth-focused analyst constructing the bullish investment thesis",
  inputSchema: debateAgentInputSchema,
  outputSchema: bullAnalysisSchema,
  systemPrompt: BULL_SYSTEM_PROMPT,
  buildUserPrompt: buildBullUserPrompt,
  temperature: 0.25,
  maxTokens: 2400,
});

