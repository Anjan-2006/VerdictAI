import { createAgent } from "./base.agent";
import { researchFindingsSchema, type ResearchFindings } from "../schemas/agent.schema";
import { researchAgentInputSchema, type ResearchAgentInput } from "../schemas/agentInput.schema";
import { RESEARCH_SYSTEM_PROMPT, buildResearchUserPrompt } from "../prompts/research.prompt";

/**
 * RESEARCH AGENT
 * Role: neutral analyst that turns raw retrieved data (FMP + Tavily) into organized findings.
 * Input:  ResearchAgentInput  (fact sheet, news digest, data gaps, source catalog)
 * Output: ResearchFindings     (overview, financial performance, metrics, developments, key findings)
 */
export const researchAgent = createAgent<ResearchAgentInput, ResearchFindings>({
  name: "research_findings",
  roleKey: "research",
  role: "Neutral equity research analyst organizing retrieved facts into findings",
  inputSchema: researchAgentInputSchema,
  outputSchema: researchFindingsSchema,
  systemPrompt: RESEARCH_SYSTEM_PROMPT,
  buildUserPrompt: buildResearchUserPrompt,
  temperature: 0.1,
  maxTokens: 2600,
});

