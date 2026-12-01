import { createAgent } from "./base.agent";
import { arbiterAnalysisSchema, type ArbiterAnalysis } from "../schemas/agent.schema";
import { arbiterAgentInputSchema, type ArbiterAgentInput } from "../schemas/agentInput.schema";
import { ARBITER_SYSTEM_PROMPT, buildArbiterUserPrompt } from "../prompts/arbiter.prompt";

/**
 * ARBITER AGENT
 * Role: independent judge that verifies bull/bear claims against the facts and produces
 *       a balanced conclusion with a calibrated confidence level.
 * Input:  ArbiterAgentInput (fact sheet + research findings + bull + bear)
 * Output: ArbiterAnalysis
 */
export const arbiterAgent = createAgent<ArbiterAgentInput, ArbiterAnalysis>({
  name: "arbiter_analysis",
  roleKey: "arbiter",
  role: "Independent investment committee chair producing a balanced assessment",
  inputSchema: arbiterAgentInputSchema,
  outputSchema: arbiterAnalysisSchema,
  systemPrompt: ARBITER_SYSTEM_PROMPT,
  buildUserPrompt: buildArbiterUserPrompt,
  temperature: 0.1,
  maxTokens: 2600,
});

