import { createAgent } from "./base.agent";
import { bearAnalysisSchema, type BearAnalysis } from "../schemas/agent.schema";
import { debateAgentInputSchema, type DebateAgentInput } from "../schemas/agentInput.schema";
import { BEAR_SYSTEM_PROMPT, buildBearUserPrompt } from "../prompts/bear.prompt";

/**
 * BEAR AGENT
 * Role: builds the strongest honest negative thesis (weaknesses, financial/competitive/market risks).
 * Runs in parallel with the Bull Agent, so it challenges the common bullish narrative
 * rather than the Bull Agent's literal output (the Arbiter reconciles both).
 * Input:  DebateAgentInput
 * Output: BearAnalysis
 */
export const bearAgent = createAgent<DebateAgentInput, BearAnalysis>({
  name: "bear_analysis",
  roleKey: "bear",
  role: "Skeptical risk analyst constructing the bearish investment thesis",
  inputSchema: debateAgentInputSchema,
  outputSchema: bearAnalysisSchema,
  systemPrompt: BEAR_SYSTEM_PROMPT,
  buildUserPrompt: buildBearUserPrompt,
  temperature: 0.25,
  maxTokens: 2400,
});

